import { encodeFunctionData, erc20Abi, getAddress } from 'viem'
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
export async function openBasket(client,wallet,address,owner,amounts,bps,runs){
  const contract=await checked(client,address,owner)
  if(amounts.length!==3||amounts.some(n=>typeof n!=='bigint'||n<0n)||
    !Number.isInteger(bps)||bps<100||bps>2000||!Number.isInteger(runs)||runs<0||runs>7)throw Error('Invalid policy')
  const total=amounts.reduce((a,b)=>a+b,0n)
  if(!total||total>10000000000n||await client.readContract({...contract,functionName:'sum'}))throw Error('Invalid entry')
  const deadline=(await client.getBlock()).timestamp+120n
  const data=encodeFunctionData({...contract,functionName:'open',args:[amounts,deadline,BigInt(bps),BigInt(runs)]})
  const approve=encodeFunctionData({abi:erc20Abi,functionName:'approve',args:[address,total]})
  return wallet.request({method:'wallet_sendCalls',params:[{version:'2.0.0',chainId:'0x3e7',from:owner,
    atomicRequired:true,calls:[{to:usdc,data:approve},{to:address,data}]}]})
}

// Run one loop per configured basket with a dedicated gas payer. Never retry ambiguous submissions.
export async function monitor({client,wallet,address,owner,gasPriceCap,signal,interval=60000}){
  if(!signal||!wallet.account||wallet.chain?.id!==999||typeof gasPriceCap!=='bigint'||gasPriceCap<=0n||interval<30000)throw Error('Invalid monitor settings')
  while(!signal.aborted){
    const contract=await checked(client,address,owner)
    const read=functionName=>client.readContract({...contract,functionName})
    if(!await read('remaining')||(await client.getBlock()).timestamp>=await read('expiry'))return
    if(await read('due')){
      const action={...contract,functionName:'rebalance',account:wallet.account}
      const gas=(await client.estimateContractGas(action))*12n/10n
      const gasPrice=await client.getGasPrice()
      if(gas<=4000000n&&gasPrice<=gasPriceCap){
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
