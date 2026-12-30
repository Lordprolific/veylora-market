import { encodeDeployData, parseEventLogs, encodeFunctionData, erc20Abi, getAddress } from 'viem'
import { setTimeout as sleep } from 'node:timers/promises'
import { compileBaskets } from './compile.mjs'

const usdc='0xb88339CB7199b77E23DB6E890353E22632Ba630f'
let artifact
async function checked(client,address,owner){
  if(await client.getChainId()!==999)throw Error('Wrong chain')
  artifact??=compileBaskets().basket
  if(await client.getCode({address})!==artifact.runtime)throw Error('Unexpected contract')
  const contract={address,abi:artifact.abi}
  const actual=await client.readContract({...contract,functionName:'owner'})
  if(getAddress(actual)!==getAddress(owner))throw Error('Owner mismatch')
  return contract
}

// Requires a fresh, owner-deployed Basket and an atomic EIP-5792 wallet.
// Returns a bundle identifier. Check wallet_getCallsStatus before reporting success.
export async function openBasket(client,wallet,address,owner,amounts,bps,runs,quote,keeper){
  const contract=await checked(client,address,owner)
  if(amounts.length!==3||amounts.some(n=>typeof n!=='bigint'||n<0n)||
    !Number.isInteger(bps)||bps<100||bps>2000||!Number.isInteger(runs)||runs<0||runs>6)throw Error('Invalid policy')
  const block=await client.getBlock()
  if(!quote||typeof quote.timestamp!=='bigint'||quote.timestamp>block.timestamp||block.timestamp-quote.timestamp>60n||
     !Array.isArray(quote.outputs)||quote.outputs.length!==3||quote.outputs.some(x=>typeof x!=='bigint'||x<0n))throw Error('Invalid or stale quote')
  const minimum=quote.outputs.map(x=>(x*995n+999n)/1000n)
  if(!Array.isArray(minimum)||minimum.length!==3||minimum.some((n,i)=>typeof n!=="bigint"||n<0n||(n===0n)!==(amounts[i]===0n))||!getAddress(keeper)||(runs&&!BigInt(keeper)))throw Error("Invalid floors or keeper")
  const total=amounts.reduce((a,b)=>a+b,0n)
  if(!total||total>10000000000n||await client.readContract({...contract,functionName:'sum'}))throw Error('Invalid entry')
  const deadline=quote.timestamp+120n
  const data=encodeFunctionData({...contract,functionName:'open',args:[amounts,deadline,BigInt(bps),BigInt(runs),minimum,keeper]})
  const approve=encodeFunctionData({abi:erc20Abi,functionName:'approve',args:[address,total]})
  return wallet.request({method:'wallet_sendCalls',params:[{version:'2.0.0',chainId:'0x3e7',from:owner,
    atomicRequired:true,calls:[{to:usdc,data:approve},{to:address,data}]}]})
}

// Run one loop per configured basket with a dedicated gas payer. Never retry ambiguous submissions.
export async function monitor({client,wallet,address,owner,gasPriceCap,signal,interval=60000}){
  if(!signal||!wallet.account||wallet.chain?.id!==999||typeof gasPriceCap!=='bigint'||gasPriceCap<=0n||!Number.isSafeInteger(interval)||interval<30000||interval>2147483647)throw Error('Invalid monitor settings')
  while(!signal.aborted){
    const contract=await checked(client,address,owner)
    const read=functionName=>client.readContract({...contract,functionName})
    if(!await read('remaining')||(await client.getBlock()).timestamp>=await read('expiry'))return
    if(getAddress(await read("keeper"))!==getAddress(wallet.account.address??wallet.account))throw Error("Wrong keeper")
    if(await read('due')){
      const action={...contract,functionName:'rebalance',account:wallet.account}
      const gas=(await client.estimateContractGas(action))*12n/10n
      const gasPrice=await client.getGasPrice()
      if(gas<=3000000n&&gasPrice<=gasPriceCap){
        await client.simulateContract(action)
        if(signal.aborted)return
        const hash=await wallet.writeContract({...action,gas,gasPrice})
        const receipt=await client.waitForTransactionReceipt({hash,confirmations:2})
        if(receipt.status!=='success')throw Error('Rebalance failed')
      }
    }
    if(!signal.aborted)await sleep(interval,undefined,{signal}).catch(e=>{if(e.name!=='AbortError')throw e})
  }
}

// Inject a connected signer. No private key, RPC or default budget is configured here.
export async function deployFactory(client,wallet,account,maxGasCost){
  if(await client.getChainId()!==999||await wallet.getChainId()!==999||wallet.chain?.id!==999)throw Error('Wrong chain')
  if(typeof maxGasCost!=='bigint'||maxGasCost<=0n)throw Error('Missing gas budget')
  const {factory,pricing}=compileBaskets()
  async function deploy(artifact,args,remaining){
    const {abi,bytecode}=artifact
    const data=encodeDeployData({abi,bytecode,args})
    const gasPrice=await client.getGasPrice()
    const estimate=await client.estimateGas({account,data})
    const gas=(estimate*103n+99n)/100n
    if(!gasPrice||!estimate||gas>3000000n||gas*gasPrice>remaining)throw Error('Deployment over budget')
    const hash=await wallet.deployContract({account,abi,bytecode,args,gas,gasPrice,type:'legacy'})
    const receipt=await client.waitForTransactionReceipt({hash,confirmations:2,timeout:90000})
    const address=receipt.contractAddress
    if(receipt.status!=='success'||!address||await client.getCode({address})!==artifact.runtime)throw Error('Verify deployment '+hash)
    return {hash,address,budget:gas*gasPrice}
  }
  const helper=await deploy(pricing,[],maxGasCost)
  try{
    const result=await deploy(factory,[helper.address],maxGasCost-helper.budget)
    if(getAddress(await client.readContract({address:result.address,abi:factory.abi,functionName:'pricing'}))!==getAddress(helper.address))throw Error('Unexpected pricing address')
    return {...result,helper}
  }catch(e){throw Error('Pricing already deployed at '+helper.address+'. Check wallet history before resuming. '+e.message)}
}

// The wallet's bundle ID is not proof of settlement. Verify a successful open on the expected chain.
export async function checkEntry(client,wallet,id,address,owner,amounts){
  if(!id||typeof id!=='string')throw Error('Missing bundle')
  const result=await wallet.request({method:'wallet_getCallsStatus',params:[id]})
  if(result.status===100)return 'pending'
  if(result.status!==200||result.atomic!==true||result.chainId!=='0x3e7'||!result.receipts?.length)throw Error('Bundle not confirmed')
  const contract=await checked(client,address,owner)
  const entry=result.receipts.at(-1)
  const receipt=await client.getTransactionReceipt({hash:entry.transactionHash})
  const events=parseEventLogs({abi:contract.abi,eventName:"Policy",logs:receipt.logs.filter(log=>getAddress(log.address)===getAddress(address))})
  if(receipt.status!=="success"||events.length!==1)throw Error('No basket receipt')
  for(let i=0;i<3;i++){
    if(await client.readContract({...contract,functionName:'target',args:[BigInt(i)]})!==amounts[i])throw Error('Allocation mismatch')
  }
  return 'confirmed'
}
