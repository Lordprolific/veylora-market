import { confirmPosition, fingerprint, loadPending, savePending } from './lib/position-journal'
import { useEffect,useState,useRef } from 'react'
import { formatUnits,isHash,type Address,type Hex,type EIP1193Provider } from 'viem'
import { watchMarketWallets,type MarketWallet } from './lib/elysium-market-auth'
import type { VaultTools } from './Payroll'
import type { Planner } from './lib/vault-series'
import { show } from './lib/market-math'
import { market,rpc,simulate } from './lib/hyper-market'
import { assertSigner,assetOf,cap,groups,isolated,labels,sendReviewed,whole,type Action } from './lib/position-engine'
import './position-panel.css'

import {positionAccount,verifyPositionAccount,tag} from './lib/position-account'
const primaryKey='vey.defi.primary'
const usd=(n:bigint)=>show(n,6)+' USDC'
const recovery=['claim','queue','repay','repayAll','withdraw','withdrawAll','release']
const clean=(err:unknown)=>err instanceof Error&&err.message.length<135&&!/http|0x|rpc|fetch/i.test(err.message)?err.message:'Request failed. Check wallet activity, balances and network before retrying.'
type Review=Awaited<ReturnType<typeof simulate>>
type Data=Awaited<ReturnType<typeof market>>
type Signer={owner:Address;wallet:MarketWallet}
function Line({label,value}:{label:string;value:string}){
  return <div className="vm-row"><span>{label}</span><b>{value}</b></div>
}
function Funding({tools,signer,disabled}:{tools:VaultTools;signer:Signer;disabled:boolean}){
  const [note,setNote]=useState('')
  const [value,amountIn]=useState('')
  const [ready,allow]=useState(false)
  const [destination,verify]=useState('')
  const [agree,accept]=useState(false)
  const {snapshot,asset,vault}=tools
  const selected=snapshot.notes.find(n=>n.commitment===note)
  if(asset==='VEYLORA')return <p>Use your HYPE or USDC Vault to fund this account.</p>
  const amount=selected?.amount
  function withdraw(){
    if(!agree||!selected||disabled||destination.toLowerCase()!==signer.owner.toLowerCase())return
    accept(false)
    tools.perform(async active=>{
      if(!active()||tag(signer.owner)===tag(vault.owner))throw Error('Vault changed.')
      try{
        const check=async()=>{
          const accounts=await signer.wallet.provider.request({method:'eth_accounts'})
          if(!active()||!Array.isArray(accounts)||isolated(accounts[0],vault.owner)!==signer.owner)throw Error('Position account changed.')
        }
        await check()
        await vault.run({type:'withdraw',commitment:note,recipient:signer.owner,positionCheck:check,feeBps:snapshot.feeBps})
      }finally{
        const refreshed=await vault.refresh()
        if(active())tools.update(refreshed)
      }
    })
  }
  function shield(){
    if(!ready||disabled||!value)return
    allow(false)
    tools.perform(async active=>{
      try{
        await vault.run({type:'deposit',amount:value,position:{address:signer.owner,provider:signer.wallet.provider as EIP1193Provider}})
        if(active())amountIn('')
      }finally{
        const refreshed=await vault.refresh()
        if(active())tools.update(refreshed)
      }
    })
  }
  return <><details><summary>Fund through the Vault relay</summary>
    <p>First check an outbound bridge quote. This withdrawal sends one whole entry to your separate account on Elysium only. You need HYPE on both networks for fees.</p>
    <select aria-label="Balance entry" disabled={disabled} value={note} onChange={e=>{setNote(e.target.value);accept(false)}}>
      <option value="">Select {asset} entry</option>
      {snapshot.notes.map((n,i)=><option key={n.commitment} value={n.commitment}>{i+1} · {n.amount} {asset}</option>)}
    </select>
    {selected&&<><p>{amount} {asset} before the current {snapshot.feeBps/100}% withdrawal fee. Destination on Elysium</p><code>{signer.owner}</code>
      <label>Confirm the receiving address from your separate wallet<input disabled={disabled} value={destination} autoComplete="off" onChange={e=>{verify(e.target.value.trim());accept(false)}}/></label>
      <label className="hype-vault-check"><input type="checkbox" checked={agree} onChange={e=>accept(e.target.checked)}/>I control this account and understand this withdrawal is public and irreversible.</label>
      <button disabled={!agree||disabled||destination.toLowerCase()!==signer.owner.toLowerCase()} onClick={withdraw}>Confirm mainnet withdrawal</button></>}
  </details>
  <details><summary>Return {asset} to your private Vault</summary>
    <p>Bridge back first. Connect both accounts on Elysium using separate wallet providers. The position account signs a public deposit. The receiving Vault address stays out of the transaction.</p>
    <label>Amount · {asset}<input inputMode="decimal" value={value} disabled={disabled} onChange={e=>{amountIn(e.target.value);allow(false)}}/></label>
    <label className="hype-vault-check"><input type="checkbox" checked={ready} onChange={e=>allow(e.target.checked)}/>Save the new private balance in this browser. Clearing site data may lose funds.</label>
    <button disabled={!ready||!value||disabled} onClick={shield}>Review {asset} deposit in wallet</button>
  </details></>
}
export default function PositionPanel({mode,tools}:{mode:Planner;tools:VaultTools|null}){
  const stake=mode==='stake', lend=mode==='lend'
  const [wallets,list]=useState<MarketWallet[]>([])
  const [choice,pick]=useState('')
  const [signer,connect]=useState<Signer>()
  const [action,change]=useState<Action>(groups[mode][0])
  const [input,set]=useState('')
  const [data,display]=useState<Data>()
  const [revision,reload]=useState(0)
  const [review,quote]=useState<Review>()
  const [checked,accept]=useState(false)
  const [busy,wait]=useState(false)
  const running=useRef(false)
  const [error,fail]=useState('')
  const [message,say]=useState('')
  const [hash,track]=useState<Hex>()
  const [recoveryHash,restore]=useState('')
  const [pending,hold]=useState(false)
  const [now,tick]=useState(Date.now)
  const [loaded,time]=useState(0)
  const epoch=useRef(0)
  const wallet=wallets.find(w=>w.id===choice)??wallets[0]
  const disabled=busy||Boolean(tools?.busy)
  const owner=signer?.owner
  const primary=tools?.vault.owner
  const [selected,setSelected]=useState<{provider:MarketWallet['provider'];address:Address}>()
  const activeAccount=selected?.provider===wallet?.provider?selected?.address:undefined
  const accountRead=useRef(0)
  function mainTag(){
    if(primary)return tag(primary)
    try{return sessionStorage.getItem(primaryKey)}catch{return null}
  }
  const sameAccount=!!activeAccount&&tag(activeAccount)===mainTag()
  async function refreshAccount(mode:'read'|'connect'|'switch'){
    const version=++accountRead.current
    const address=await positionAccount(wallet.provider,mode)
    if(version!==accountRead.current)return
    setSelected(address?{provider:wallet.provider,address}:undefined)
    if(!address&&mode!=='read')say('No connected account. Connect an account in your wallet.')
    if(mode==='switch'&&address===activeAccount)say('Switch accounts inside your wallet, return here and tap Refresh account.')
  }
  useEffect(()=>{
    epoch.current++
    if(!wallet||signer)return
    const provider=wallet.provider
    const update=()=>{
      setSelected(undefined)
      void refreshAccount('read').catch(()=>{})
    }
    update()
    const changed=()=>{say('');update()}
    provider.on?.('accountsChanged',changed)
    window.addEventListener('focus',update)
    return ()=>{
      accountRead.current++
      provider.removeListener?.('accountsChanged',changed)
      window.removeEventListener('focus',update)
    }
  },[wallet?.provider,signer,primary])
  useEffect(()=>watchMarketWallets(list),[])
  useEffect(()=>{
    if(primary)try{sessionStorage.setItem(primaryKey,tag(primary))}catch{ /* Require a connected Vault instead. */ }
    if(primary&&primary.toLowerCase()===owner?.toLowerCase()){connect(undefined);quote(undefined)}
  },[primary,owner])
  useEffect(()=>{
    const timer=setInterval(()=>tick(Date.now()),3000)
    return ()=>{clearInterval(timer);epoch.current++}
  },[])
  useEffect(()=>{
    let active=true
    display(undefined);fail('')
    market(stake,owner).then(next=>{if(active){display(next);time(Date.now())}})
      .catch(()=>{if(active)fail('Live HyperEVM data unavailable. Refresh before continuing.')})
    return ()=>{active=false}
  },[stake,owner,revision])
  useEffect(()=>{
    if(!signer)return
    const provider=signer.wallet.provider
    const reset=()=>{epoch.current++;connect(undefined);quote(undefined);accept(false);say('Account or network changed. Reconnect to review.')}
    provider.on?.('accountsChanged',reset)
    provider.on?.('chainChanged',reset)
    return ()=>{provider.removeListener?.('accountsChanged',reset);provider.removeListener?.('chainChanged',reset)}
  },[signer])
  const check=(address:Address,a:Action)=>{
    const main=mainTag()
    if(main===tag(address))throw Error('Use a separate account for this position.')
    if(!main&&!recovery.includes(a))throw Error('Open your Elysium Vault first in this tab to separate your main account.')
  }
  async function run(task:()=>Promise<void>){
    if(disabled||running.current)return
    running.current=true;wait(true);say('')
    try{await task()}catch(e){say(clean(e))}finally{running.current=false;wait(false)}
  }
  async function select(){
    if(!activeAccount)return
    const address=activeAccount
    const version=epoch.current
    await verifyPositionAccount(wallet.provider,address,mainTag)
    if(version!==epoch.current)return
    const row=loadPending(localStorage,'vey.pending.'+tag(address))
    track(row?.hash);hold(!!row);restore('')
    connect({wallet,owner:address});quote(undefined);accept(false)
  }
  async function prepare(){
    if(!signer)return
    const provider=signer.wallet.provider
    check(signer.owner,action)
    if(await provider.request({method:'eth_chainId'})!=='0x3e7'){
      await provider.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x3e7'}]})
      connect(undefined);say('Reconnect the position account on HyperEVM.');return
    }
    await assertSigner(provider,signer.owner)
    const version=epoch.current
    const next=await simulate(action,input,signer.owner)
    if(version===epoch.current){quote(next);accept(false)}
  }
  async function receipt(tx:Hex,address:Address){
    const key='vey.pending.'+tag(address)
    try{
      const r=await rpc.waitForTransactionReceipt({hash:tx,timeout:35000,confirmations:2})
      const actual=await rpc.getTransaction({hash:r.transactionHash})
      const status=confirmPosition(localStorage,key,address,r.transactionHash,actual,r)
      track(r.transactionHash);hold(false);restore('');reload(n=>n+1)
      say(status==='legacy'?'Earlier receipt found. Check the action in your wallet.':status==='success'?'Transaction confirmed. Check the updated position.':'Transaction reverted. No automatic retry.')
    }catch{say('Receipt pending or unmatched. Check wallet history. Do not resubmit.')}
  }
  async function submit(){
    if(!review||!signer||!checked||pending)return
    const {owner:address,wallet:{provider}}=signer
    const version=epoch.current
    quote(undefined);accept(false)
    const key='vey.pending.'+tag(address)
    await navigator.locks.request(key,{ifAvailable:true},async lock=>{
      if(!lock||loadPending(localStorage,key))throw Error('Another transaction is pending. Reconnect to check its receipt.')
      const fresh=await simulate(action,input,address,review.step.approval?review.step.amount:undefined)
      const row={digest:fingerprint(address,fresh.step),after:String(await rpc.getBlockNumber({cacheTime:0}))}
      let started=false
      try{
        const tx=await sendReviewed(provider,address,review.step,fresh.step,review.until,()=>{
          check(address,action)
          if(version!==epoch.current)throw Error('Session changed.')
          savePending(localStorage,key,row)
          started=true;hold(true);track(undefined)
        })
        if(typeof tx!=='string'||!isHash(tx))throw Error('Unknown transaction status.')
        track(tx);savePending(localStorage,key,{...row,hash:tx})
        await receipt(tx,address)
      }catch(e){
        if(started&&(e as {code?:number})?.code===4001){
          localStorage.removeItem(key);hold(false);throw Error('Wallet request declined.')
        }
        if(started)throw Error('Uncertain submission. Check wallet history and enter the transaction hash before continuing.')
        throw e
      }
    })
  }
  const p=data?.p
  const stale=now-loaded>90000
  return <div className="hype-vault-form vm-market vp">
    <div className="vm-row"><span>HYPEREVM · MAINNET</span><button disabled={disabled} onClick={()=>{quote(undefined);reload(n=>n+1)}}>Refresh</button></div>
    <div className="vm-card">
      <span>{stake?'Kinetiq · liquid staking':'Morpho Blue · kHYPE / USDC'}</span>
      {error?<p role="alert">{error}</p>:!data||!p?<p>Reading HyperEVM…</p>:stale?<p>Refresh for current figures.</p>:<>
        <strong>{stake?show(data.total)+' kHYPE':usd(p.room)}</strong>
        <span>{stake?'Total kHYPE supply':'Available liquidity'}</span>
        {!stake&&<><Line label={lend?'Supply APR':'Borrow APR'} value={show(lend?data.supplyApr:data.apr,2)+'%'}/>
          <Line label="kHYPE oracle" value={p.price?'$'+show(p.price,24):'Unavailable'}/></>}
        <span>Block {String(data.blockNumber)}</span>
      </>}
    </div>
    <p>Use a separate wallet account. Vault funding uses a relay. The bridge, account, balances and all provider actions are public and can be correlated.</p>
    {!signer?<><p>{mainTag()?'Verify a second address you control. This signature grants no spending permission.':'Open your Vault in this tab before starting a new position. You can still verify an existing position to exit.'}</p>
      {wallet&&<><label>Wallet app<select aria-label="Position wallet" disabled={disabled} value={wallet.id} onChange={e=>pick(e.target.value)}>{wallets.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
        {activeAccount&&<p aria-live="polite">Active account · <code>{activeAccount.slice(0,6)}…{activeAccount.slice(-4)}</code>{sameAccount?' (Vault account)':''}</p>}
        {sameAccount&&<p>This is your Vault address. Choose another account in {wallet.name} or use a second wallet app. Switching in the same app can close your Vault in this tab.</p>}
        {activeAccount&&<button disabled={disabled} onClick={()=>void run(()=>refreshAccount('switch'))}>Choose another account</button>}
        <button disabled={disabled} onClick={()=>void run(()=>refreshAccount('read'))}>Refresh account</button>
      </>}
      {!sameAccount&&<button className="hype-vault-button" disabled={!wallet||disabled} onClick={()=>void run(activeAccount?select:()=>refreshAccount('connect'))}>{!wallet?'Open in a wallet browser':activeAccount?'Verify separate account':'Connect position account'}</button>}</>:<>
      <code>{owner}</code>
      <button disabled={disabled} onClick={()=>{connect(undefined);quote(undefined);track(undefined);hold(false)}}>Disconnect position account</button>
      {tools&&primary?.toLowerCase()!==owner?.toLowerCase()&&<Funding key={owner+':'+primary+':'+tools.snapshot.feeBps} tools={tools} signer={signer} disabled={disabled||pending}/>}
      {p&&p.account===owner&&!stale&&<>
        <Line label="Wallet HYPE" value={show(p.hype)}/><Line label="Wallet kHYPE" value={show(p.receipt)}/><Line label="Wallet USDC" value={usd(p.stable)}/>
        {!stake&&<><Line label="Supplied" value={usd(p.supplied)}/><Line label="Collateral" value={show(p.collateral)+' kHYPE'}/><Line label="Debt" value={usd(p.debt)}/>
          {!lend&&<Line label="60% limit including debt" value={p.price?usd(cap(p.collateral,p.price)):'Unavailable'}/>}</>}
      </>}
      <label>Action<select disabled={disabled||pending} value={action} onChange={e=>{change(e.target.value as Action);set('');quote(undefined);say('')}}>
        {groups[mode].map(a=><option key={a} value={a}>{labels[a]}</option>)}</select></label>
      {!whole(action)&&<label>{action==='claim'?'Withdrawal ID from Kinetiq':'Amount · '+assetOf(action)}<input disabled={disabled||pending} inputMode="decimal" maxLength={31} value={input} onChange={e=>{set(e.target.value);quote(undefined)}}/></label>}
      <p>{stake?'Unstaking requires a queue request and a later claim. Check the withdrawal ID and readiness on Kinetiq.':lend?'Rates vary. Withdrawals require liquidity. Bad debt can cause losses.':'Liquidation can occur at 77% LTV. Repay all uses shares and requests a 0.1% allowance buffer for interest. Unused approval may remain.'}</p>
      {review&&now<review.until?<div className="vm-card">
        <b>{review.step.title}</b><code>{review.step.to}</code>
        <Line label={action==='claim'?'Request ID':'Amount'} value={action==='claim'?String(review.step.amount):formatUnits(review.step.amount,review.step.token==='USDC'?6:18)+' '+review.step.token}/>
        <Line label="Estimated gas" value={formatUnits(review.fee,18)+' HYPE'}/>
        {review.step.approval&&<p>Approval only. Spender · {action==='queue'?'Kinetiq staking manager':'Morpho Blue'}. Review the action separately after confirmation.</p>}
        <label className="hype-vault-check"><input type="checkbox" checked={checked} onChange={e=>accept(e.target.checked)}/>I understand this is a public mainnet transaction with real funds.</label>
        <button className="hype-vault-button" disabled={disabled||pending||!checked} onClick={()=>void run(submit)}>Confirm in wallet</button>
      </div>:<button className="hype-vault-button" disabled={disabled||pending||(!whole(action)&&!input)} onClick={()=>void run(prepare)}>Simulate and review</button>}
      {hash&&<a href={'https://hyperevmscan.io/tx/'+hash} target="_blank" rel="noreferrer">View transaction ↗</a>}
      {pending&&<>
        <label>Pending or replacement transaction hash<input disabled={disabled} value={recoveryHash} placeholder={hash??'0x…'} onChange={e=>restore(e.target.value.trim())}/></label>
        <button disabled={disabled||!isHash(recoveryHash||hash||'')} onClick={()=>void run(async()=>{await navigator.locks.request('vey.pending.'+tag(signer.owner),()=>receipt((recoveryHash||hash) as Hex,signer.owner))})}>Check receipt</button>
        <p>Do not retry a pending action. If the wallet lost the response, retrieve the hash from its history. You can still manage your position on the provider site.</p>
      </>}
    </>}
    {busy&&<p role="status">Checking transaction or wallet…</p>}
    {message&&<p role="status">{message}</p>}
    <details><summary>Funding and recovery</summary>
      <p>Use only the separate account for both bridge directions. Verify the destination and gas before transferring. Routes may be unavailable. Keep your wallet backup. The same account controls your positions on the provider site.</p>
      <a href="/multichain/?position=out" target="_blank" rel="noreferrer">Elysium → HyperEVM ↗</a>
      <a href="/multichain/?position=back" target="_blank" rel="noreferrer">HyperEVM → Elysium ↗</a>
      <a href={stake?'https://kinetiq.xyz/':'https://app.morpho.org/hyperevm/variable/0x96c47d3797394dd25e33f814216793a89d2e6edcc54d1dac3ab4c2b2d82a73b9/usdc-khype'} target="_blank" rel="noreferrer">{stake?'Kinetiq':'Morpho'} ↗</a>
    </details>
  </div>
}
