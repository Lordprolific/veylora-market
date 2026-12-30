import {useEffect,useState,useMemo} from 'react'
import {formatUnits,zeroAddress} from 'viem'
import {session,config,tokens,type Provider} from './lib/basket-wallet'
import {cash,parseCash} from './lib/strategies'

type State=Awaited<ReturnType<ReturnType<typeof session>['discover']>>
export default function BasketWallet({provider,owner,amounts}:{provider?:Provider,owner?:string|null,amounts?:bigint[]}){
 const api=useMemo(()=>provider&&owner&&config?session(provider,owner,config):null,[provider,owner])
 const [position,set]=useState<State>()
 const [busy,lock]=useState(false)
 const [message,report]=useState('')
 const [auto,toggle]=useState(false)
 const [credit,edit]=useState('')
 const [pending,track]=useState<string|null>(null)
 useEffect(()=>{
   let active=true
   set(undefined)
   report('')
   if(api){
     try{track(api.pending())}catch{report('Enable browser storage for transaction tracking.')}
     api.discover().then(x=>{if(active)set(x)}).catch(()=>{if(active)report('Could not verify your positions. Refresh before signing.')})
   }
   return ()=>{active=false}
 },[api])
 if(!api||!config)return <div className="vs-run">
   {!config?.enable&&<p>New basket deposits are paused. Reviewing an allocation does not move funds.</p>}
   <p>Connect the wallet linked to your dashboard to view existing HyperEVM positions.</p>
 </div>
 const a=amounts?.slice(0,3)
 const total=a?.reduce((s,x)=>s+x,0n)??0n
 const pos=position?.address?position:null
 const i=pos?.i??0n
 const address=pos?.address
 const enabled=config.enable
 async function run(task:()=>Promise<unknown>,index?:bigint){
   if(!api||busy)return
   lock(true)
   report('Checking wallet and network…')
   try{
     await task()
     set(await api.discover(index))
     report('Wallet and positions refreshed.')
   }catch(e){
     const err=e as {shortMessage?:string,message?:string,code?:number}
     report(err.code===4001?'Cancelled in wallet.':(err.shortMessage||err.message||'Check your wallet history before retrying.').slice(0,200))
   }finally{lock(false);track(api.pending())}
 }
 const button=(label:string,task:()=>Promise<unknown>,index:bigint|undefined=i)=>
   <button type="button" disabled={busy||!!pending} onClick={()=>run(task,index)}>{label}</button>
 return <div className="vs-run" style={{overflowWrap:'anywhere'}}>
  <h2>HyperEVM positions</h2>
  {!enabled&&<p>New basket deposits are paused. You can still review allocations and manage existing positions.</p>}
  {position?.count===0n&&<p>No baskets found for this wallet.</p>}
  {enabled&&position&&(!pos||!!pos.sum)&&<p>Creating an empty basket costs HYPE. Check the final gas limit in your wallet. On HyperEVM fast blocks, cancel if your wallet increases it above 3,000,000.</p>}
  <p>Public transactions on HyperEVM (999). Use native USDC and keep HYPE for gas. This wallet is separate from your private vault.</p>
  <div className="vs-buttons">
   <button disabled={busy} onClick={()=>run(api.switchChain,pos?i:undefined)}>Switch to HyperEVM</button>
   <button disabled={busy} onClick={()=>run(api.confirm,pending?undefined:pos?i:undefined)}>{pending?'Check transaction':'Refresh'}</button>
   {enabled&&position&&(!pos||!!pos.sum)&&<button disabled={busy||!!pending} onClick={()=>run(api.create)}>Create empty basket</button>}
  </div>
  {pending&&<p>Pending transaction · {pending}</p>}
  <p role="status">{message}</p>
  {pos&&address&&<>
    <div className="vs-buttons">
     {i>0n&&button('Previous basket',async()=>{},i-1n)}
     <b>Basket {String(i+1n)} of {String(pos.count)}</b>
     {i+1n<pos.count&&button('Next basket',async()=>{},i+1n)}
    </div>
    <small>{address}</small>
    <p>Idle balances · {pos.balances.map((x,j)=>(x===null?'Unavailable':formatUnits(x,j?18:6))+' '+['USDC','WHYPE','kHYPE'][j]).join(' · ')}</p>
    {!!pos.allowance&&<div className="vs-buttons">{button('Revoke '+cash(pos.allowance)+' USDC approval',()=>api.approve(i,address))}</div>}
    {!pos.sum&&enabled&&<>
      {!total?<p>Review an allocation above to fund this basket.</p>:total>10000000000n?<p>Reduce the active allocation to 10,000 USDC or less.</p>:<>
        <p>Approve exactly {cash(total)} USDC, then confirm the deposit. A cancelled or failed deposit can leave the approval active. Revoke it here.</p>
        {config.keeper!==zeroAddress&&<label className="vs-toggle"><input type="checkbox" disabled={busy} checked={auto} onChange={e=>toggle(e.target.checked)}/>Allow up to six rebalances in seven days, at least 24 hours apart, at five percentage points of drift. Trades incur costs.</label>}
        <p>Each position must receive at least 99.5% of its quoted output. Liquidity and lending withdrawals depend on market conditions.</p>
        <div className="vs-buttons">{!pos.allowance?button('Approve '+cash(total)+' USDC',()=>api.approve(i,address,a)):
          pos.allowance===total?button('Deposit '+cash(total)+' USDC',()=>api.deposit(i,address,a!,auto)):<p>Revoke the previous approval before changing the amount.</p>}</div>
      </>}
    </>}
    {!!pos.sum&&<>
     <p>Initial allocation · {cash(pos.sum)} USDC. {pos.remaining>0n?'Remaining rebalances · '+String(pos.remaining)+' · Policy ends '+new Date(Number(pos.expiry)*1000).toLocaleString():'Automatic rebalancing is off.'}</p>
     <p>Pausing or withdrawing permanently stops automation. Exit returns the underlying tokens to your wallet. If lending liquidity is limited, withdraw each position separately.</p>
     <div className="vs-buttons">
      {!!pos.remaining&&button('Pause permanently',()=>api.manage(i,address,'pause'))}
      {button('Exit all positions',()=>api.manage(i,address,'exit'))}
      {button('Remove liquidity to basket',()=>api.manage(i,address,'removeLiquidity'))}
     </div>
     <label>Partial lending withdrawal (USDC)<input value={credit} inputMode="decimal" onChange={e=>edit(e.target.value)}/></label>
     <div className="vs-buttons">{button('Withdraw lending',()=>api.manage(i,address,'withdrawCredit',parseCash(credit)))}</div>
    </>}
    <div className="vs-buttons">{tokens.map((t,j)=><span key={t}>{button('Claim '+['USDC','WHYPE','kHYPE'][j],()=>api.manage(i,address,'claim',t))}</span>)}</div>
  </>}
 </div>
}
