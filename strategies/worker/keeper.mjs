// One process per keeper. Single allowlisted pilot basket. No general-purpose signing endpoint.
import {PrivyClient} from '@privy-io/node'
import {createViemAccount} from '@privy-io/node/viem'
import {createWalletClient,createPublicClient,http,getAddress,defineChain,zeroAddress,parseEther} from 'viem'
import {existsSync,writeFileSync,unlinkSync} from 'node:fs'
import {monitor} from '../client.mjs'
import {compileBaskets} from '../compile.mjs'
const required=k=>{if(!process.env[k])throw Error('Missing '+k);return process.env[k]}
const address=k=>{const a=getAddress(required(k));if(a===zeroAddress)throw Error('Invalid '+k);return a}
async function main(){
 const privy=new PrivyClient({appId:required('PRIVY_APP_ID'),appSecret:required('PRIVY_APP_SECRET')})
 const signer=required('KEEPER_SIGNER_ID'),ownerId=required('KEEPER_OWNER_ID'),policy=required('KEEPER_POLICY_ID')
 if(signer===ownerId)throw Error('Separate the owner and worker keys')
 if(process.argv[2]==='create'){
   const wallet=await privy.wallets().create({chain_type:'ethereum',owner_id:ownerId,additional_signers:[{signer_id:signer,override_policy_ids:[policy]}],idempotency_key:required('KEEPER_CREATION_ID')})
   console.log('Wallet ID',wallet.id,'Public address',wallet.address)
   return
 }
 const walletId=required('PRIVY_WALLET_ID'),keeper=address('BASKET_KEEPER_ADDRESS')
 const record=await privy.wallets().get(walletId)
 if(getAddress(record.address)!==keeper||record.owner_id!==ownerId||!record.additional_signers?.some(s=>s.signer_id===signer&&s.override_policy_ids?.includes(policy)))throw Error('Signer configuration mismatch')
 const chain=defineChain({id:999,name:'HyperEVM',nativeCurrency:{name:'HYPE',symbol:'HYPE',decimals:18},rpcUrls:{default:{http:['https://rpc.hyperliquid.xyz/evm']}}})
 const client=createPublicClient({chain,transport:http(),cacheTime:0})
 const registry=address('BASKET_FACTORY_ADDRESS'),owner=address('BASKET_OWNER_ADDRESS'),target=address('BASKET_ADDRESS')
 const {basket,factory,pricing}=compileBaskets()
 if(await client.getChainId()!==999||await client.getCode({address:registry})!==factory.runtime||await client.getCode({address:target})!==basket.runtime)throw Error('Code mismatch')
 const helper=await client.readContract({address:registry,abi:factory.abi,functionName:'pricing'})
 if(await client.getCode({address:helper})!==pricing.runtime)throw Error('Pricing code mismatch')
 const registered=await client.readContract({address:registry,abi:factory.abi,functionName:'baskets',args:[owner,BigInt(required('BASKET_INDEX'))]})
 const read=functionName=>client.readContract({address:target,abi:basket.abi,functionName})
 if(getAddress(registered)!==target||getAddress(await read('owner'))!==owner||getAddress(await read('keeper'))!==keeper||owner===keeper)throw Error('Basket mismatch')
 const gasPriceCap=BigInt(required('MAX_GAS_PRICE_WEI'))
 const limit=parseEther(required('MAX_FEE_HYPE'))
 if(gasPriceCap<=0n||limit<=0n)throw Error('Invalid gas limits')
 console.log('Verified',target,'due',await read('due'),'remaining',String(await read('remaining')))
 if(process.argv[2]!=='run')return
 const marker=required('PENDING_FILE')
 if(!marker.startsWith('/')||existsSync(marker))throw Error('Inspect prior transaction and persistent state')
 const account=createViemAccount(privy,{walletId,address:keeper,authorizationContext:{authorization_private_keys:[required('PRIVY_AUTHORIZATION_KEY').replace(/^wallet-auth:/,'')]}})
 const wallet=createWalletClient({chain,account,transport:http(undefined,{retryCount:0})})
 const signal=new AbortController()
 process.once('SIGTERM',()=>signal.abort())
 const bounded={chain,account,async writeContract(tx){
   if(tx.address!==target||tx.functionName!=='rebalance'||tx.args?.length||tx.value||tx.gas*tx.gasPrice>limit)throw Error('Policy rejected')
   writeFileSync(marker,'Submission pending '+new Date().toISOString(),{flag:'wx',mode:0o600,flush:true})
   const hash=await wallet.writeContract({...tx,type:'legacy'})
   writeFileSync(marker,hash,{flush:true})
   console.log('Submitted',hash)
   return hash
 }}
 await monitor({client:{...client,async waitForTransactionReceipt(opts){
   const r=await client.waitForTransactionReceipt({...opts,timeout:120000})
   if(r.status==='success'&&r.transactionHash===opts.hash&&getAddress(r.to)===target&&getAddress(r.from)===keeper)unlinkSync(marker)
   else throw Error('Unverified receipt')
   console.log('Confirmed',opts.hash)
   return r
 }},wallet:bounded,address:target,owner,gasPriceCap,signal:signal.signal})
}
main().catch(e=>{console.error('Keeper stopped.',e.message?.startsWith('Missing ')?e.message:'Check signer, policy, chain and pending transaction before restarting.');process.exitCode=1})
