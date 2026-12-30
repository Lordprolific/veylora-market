import {createPublicClient, toHex, http, getAddress, encodeFunctionData, erc20Abi, zeroAddress, parseEventLogs, type Abi, type Address, type Hex} from 'viem'

export type Provider={request:(args:{method:string,params?:unknown[]})=>Promise<unknown>}
type Artifact={abi:Abi,runtime:Hex}
export type Config={factory:Address,keeper:Address,registry:Artifact,pricingRuntime:Hex,basket:Artifact,enable:boolean}
declare const __BASKET_CONFIG__:Config|null
export const config=typeof __BASKET_CONFIG__==='undefined'?null:__BASKET_CONFIG__
const rpc=createPublicClient({transport:http('https://rpc.hyperliquid.xyz/evm',{retryCount:1,timeout:15000}),cacheTime:0})
const usdc='0xb88339CB7199b77E23DB6E890353E22632Ba630f'
export const tokens=[usdc,'0x5555555555555555555555555555555555555555','0xfD739d4e423301CE9385c1fb8850539D657C296D'] as const
export const drift=500n
const cap=10000000000n
export function session(provider:Provider,account:string,cfg:Config,client=rpc){
 const owner=getAddress(account), factory=getAddress(cfg.factory), keeper=getAddress(cfg.keeper)
 const key='veylora:pending:999:'+factory+':'+owner
 async function verify(){
   if(await client.getChainId()!==999||factory===zeroAddress||await client.getCode({address:factory})!==cfg.registry.runtime)throw Error('Cannot verify the HyperEVM factory.')
   const helper=getAddress(await read(factory,'pricing') as string)
   if(await client.getCode({address:helper})!==cfg.pricingRuntime)throw Error('Unexpected pricing contract.')
 }
 async function identity(){
   const addresses=await provider.request({method:'eth_accounts'})
   if(!Array.isArray(addresses)||!addresses[0]||getAddress(addresses[0])!==owner)throw Error('Reconnect the original account.')
   if(await provider.request({method:'eth_chainId'})!=='0x3e7')throw Error('Switch your wallet to HyperEVM first.')
 }
 const read=(address:Address,functionName:string,args:unknown[]=[])=>client.readContract({address,abi:address===factory?cfg.registry.abi:cfg.basket.abi,functionName,args})
 async function discover(index?:bigint){
   await verify()
   const count=await read(factory,'count',[owner]) as bigint
   if(!count)return {count}
   const i=index??count-1n
   if(i<0n||i>=count)throw Error('Invalid basket number.')
   const address=getAddress(await read(factory,'baskets',[owner,i]) as string)
   if(await client.getCode({address})!==cfg.basket.runtime||getAddress(await read(address,'owner') as string)!==owner)throw Error('Cannot verify basket ownership.')
   const [sum,remaining,expiry,allowance,balances]=await Promise.all([
     read(address,'sum'),read(address,'remaining'),read(address,'expiry'),
     client.readContract({address:usdc,abi:erc20Abi,functionName:'allowance',args:[owner,address]}),
     Promise.all(tokens.map(token=>client.readContract({address:token,abi:erc20Abi,functionName:'balanceOf',args:[address]}).catch(()=>null)))
   ])
   return {count,i,address,sum:sum as bigint,remaining:remaining as bigint,expiry:expiry as bigint,allowance,balances}
 }
 async function confirm(){
   const hash=localStorage.getItem(key) as Hex|null
   if(!hash)return
   const receipt=await client.waitForTransactionReceipt({hash,confirmations:2,timeout:90000})
   if(receipt.transactionHash!==hash||getAddress(receipt.from)!==owner)throw Error('Receipt mismatch.')
   if(localStorage.getItem(key)===hash)localStorage.removeItem(key)
   if(receipt.status!=='success')throw Error('Transaction reverted. Check any outstanding allowance.')
   return receipt
 }
 async function send(to:Address,data:Hex){
   await identity()
   if(localStorage.getItem(key))throw Error('Check your pending transaction before submitting another.')
   await client.call({account:owner,to,data})
   const gas=((await client.estimateGas({account:owner,to,data}))*110n+99n)/100n
   if(gas>3000000n)throw Error('Gas estimate exceeds the fast block limit.')
   await identity()
   const hash=await provider.request({method:'eth_sendTransaction',params:[{from:owner,to,data,gas:toHex(gas),value:'0x0',chainId:'0x3e7'}]})
   if(typeof hash!=='string'||!/^0x[0-9a-f]{64}$/i.test(hash))throw Error('Unknown result. Check wallet history before retrying.')
   localStorage.setItem(key,hash)
   return confirm()
 }
 function entry(){
   if(!cfg.enable)throw Error('New deposits are disabled.')
 }
 async function create(){
   entry()
   await verify()
   const receipt=await send(factory,encodeFunctionData({abi:cfg.registry.abi,functionName:'create'}))
   if(!receipt||parseEventLogs({abi:cfg.registry.abi,eventName:'Created',logs:receipt.logs.filter(l=>getAddress(l.address)===factory)}).length!==1)throw Error('Creation unverified. Refresh positions.')
 }
 function amount(a:bigint[]){
   if(a.length!==3||a.some(x=>x<0n))throw Error('Invalid allocation.')
   const n=a.reduce((x,y)=>x+y,0n)
   if(!n||n>cap)throw Error('Active amount must be above zero and at most 10,000 USDC.')
   return n
 }
 async function current(i:bigint,address:Address){
   const state=await discover(i)
   if(state.address!==address)throw Error('Basket changed. Refresh.')
   return state
 }
 async function approve(i:bigint,address:Address,a?:bigint[]){
   const state=await current(i,address)
   if(a){
     entry()
     if(state.sum||state.allowance)throw Error('Use a fresh basket and revoke any prior allowance.')
   }
   await send(usdc,encodeFunctionData({abi:erc20Abi,functionName:'approve',args:[address,a?amount(a):0n]}))
 }
 async function deposit(i:bigint,address:Address,a:bigint[],auto:boolean){
   entry()
   const state=await current(i,address)
   if(state.sum||state.allowance!==amount(a))throw Error('Approve the exact amount for this empty basket.')
   if(auto&&(keeper===zeroAddress||keeper===owner||keeper===address))throw Error('Keeper unavailable.')
   const block=await client.getBlock()
   if(Math.abs(Date.now()/1000-Number(block.timestamp))>60)throw Error('Stale network data.')
   const args=(floors:bigint[])=>[a,block.timestamp+120n,drift,auto?6n:0n,floors,auto?keeper:zeroAddress]
   // Simulate the exact approved trade, from the owner. The low floors are never sent for signing.
   const {result}:{result:unknown}=await client.simulateContract({account:owner,address,abi:cfg.basket.abi,functionName:'open',args:args(a.map(x=>x?1n:0n)),blockNumber:block.number})
   if(!Array.isArray(result)||result.length!==3||result.some((x,j)=>typeof x!=='bigint'||!!x!==!!a[j]))throw Error('Invalid quote.')
   const floors=result.map(x=>(x*995n+999n)/1000n)
   if(Date.now()/1000-Number(block.timestamp)>60)throw Error('Quote expired.')
   const receipt=await send(address,encodeFunctionData({abi:cfg.basket.abi,functionName:'open',args:args(floors)}))
   if(!receipt||parseEventLogs({abi:cfg.basket.abi,eventName:'Policy',logs:receipt.logs.filter(l=>getAddress(l.address)===address)}).length!==1||
      (await Promise.all(a.map((_,j)=>read(address,'target',[BigInt(j)])))).some((x,j)=>x!==a[j])||
      getAddress(await read(address,'keeper') as string)!==(auto?keeper:zeroAddress))throw Error('Deposit unverified. Check positions before retrying.')
 }
 async function manage(i:bigint,address:Address,action:'pause'|'exit'|'withdrawCredit'|'removeLiquidity'|'claim',value?:bigint|Address){
   await current(i,address)
   if(action==='claim'&&!tokens.some(t=>t===value))throw Error('Unknown asset.')
   if(action==='withdrawCredit'&&(typeof value!=='bigint'||value<=0n))throw Error('Enter a positive USDC amount.')
   const args=action==='exit'?[true,true]:action==='claim'||action==='withdrawCredit'?[value]:[]
   await send(address,encodeFunctionData({abi:cfg.basket.abi,functionName:action,args}))
 }
 return {create,discover,confirm,approve,deposit,manage,pending:()=>localStorage.getItem(key),
 switchChain:()=>provider.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x3e7'}]})}
}
