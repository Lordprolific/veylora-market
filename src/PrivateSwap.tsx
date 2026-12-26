import { useEffect, useState } from 'react'
import { ArrowDown, ArrowLeftRight } from 'lucide-react'
import type { SwapQuote } from '@gloamtrade/sdk'
import type { VaultTools } from './Payroll'
import { displayUnits, isFinal, opposite, priceEntry, swapStatus, type SwapSide } from './lib/private-swap'
import { networkMessage } from './lib/public-rpc'
import './private-swap.css'

const url=(side:SwapSide)=>(side==='USDC'?'/usdc':'')+'/vault#vault-swap'
export default function PrivateSwap({from,tools,busy}:{from:SwapSide;tools:VaultTools|null;busy:boolean}){
  const to=opposite(from)
  const [value,setValue]=useState('')
  const [quote,setQuote]=useState<SwapQuote>()
  const [loading,setLoading]=useState(false)
  const [message,setMessage]=useState('')
  const [accepted,setAccepted]=useState(false)
  const [until,setUntil]=useState(0)
  const entries=tools?.snapshot.notes??[]
  const entry=entries.find(n=>n.commitment===value)
  const amount=tools?entry?.amount??'':value
  const last=tools?.snapshot.swaps?.[0]
  const unresolved=last&&!isFinal(last.status)
  const disabled=busy||loading
  useEffect(()=>{
    if(!quote)return
    const tick=()=>setUntil(Math.max(0,Math.ceil((quote.quotedAt+30000-Date.now())/1000)))
    tick()
    const timer=setInterval(tick,500)
    return ()=>clearInterval(timer)
  },[quote])
  function change(next:string){setValue(next);setQuote(undefined);setAccepted(false);setMessage('')}
  async function price(){
    setLoading(true);setMessage('');setAccepted(false);setQuote(undefined)
    try {setQuote(await priceEntry(from,amount))}
    catch(err){
      const reason=networkMessage(err)??(err instanceof Error?err.message.split('\n')[0]:'')
      setMessage(!reason||/gloam|fetch|https?:|0x.{30}/i.test(reason)?'Quote unavailable. Check the network and try again.':reason.slice(0,190))
    } finally {setLoading(false)}
  }
  function execute(action:'swap'|'check'|'refund'|'exit'){
    if(!tools)return
    const {vault,update,perform}=tools
    perform(async active=>{
      setMessage('');setAccepted(false);setQuote(undefined)
      try {
        if(action==='swap'&&quote&&entry&&accepted&&until>0){
          await vault.swap(entry.commitment,quote,active)
          setValue('')
        } else if(action!=='swap'&&last){
          await vault.recoverSwap(last.escrow,action,active)
          if(action!=='check')setMessage('Recovery submitted. Check status again shortly.')
        }
      } finally {
        const next=await vault.refresh()
        if(active())update(next)
      }
    })
  }
  return <div className="hype-vault-form private-swap">
    <header><span>Elysium mainnet</span><a href={url(to)}><ArrowLeftRight size={14}/> Reverse pair</a></header>
    {last&&<div className="ps-history" role="status">
      <b>{last.amount} {from} → {to}</b>
      <p>{swapStatus(last.status)}</p>
      {last.hash&&<small>Transaction · {last.hash}</small>}
      {last.status==='swapped'&&<a href={url(to)}>Open {to} Vault</a>}
      {unresolved&&<button disabled={disabled} onClick={()=>execute('check')}>Check swap status</button>}
      {last.status==='refund_ready'&&<button disabled={disabled} onClick={()=>execute('refund')}>Return funds to Vault</button>}
      {last.status==='exit_ready'&&<><p>Public withdrawal to {last.destination}. This reveals your address and amount.</p>
        <button disabled={disabled} onClick={()=>execute('exit')}>Confirm public withdrawal</button></>}
    </div>}
    {!unresolved&&<>
      <div className="ps-pair">
        <label>From your {from} Vault
          {tools?<select value={value} disabled={disabled||!entries.length} onChange={e=>change(e.target.value)}>
            <option value="">{entries.length?'Select a balance entry':'No spendable entries'}</option>
            {entries.map((n,i)=><option key={n.commitment} value={n.commitment}>{n.amount} {from} · Entry {i+1}</option>)}
          </select>:<input aria-label={'Quote amount in '+from} inputMode="decimal" maxLength={29} disabled={disabled} placeholder="0.00" value={value} onChange={e=>change(e.target.value)}/>}
        </label>
        <ArrowDown size={18} aria-hidden="true"/>
        <div>To your {to} Vault<strong>{quote?displayUnits(quote.plan.amountOut,to):'—'} {to}</strong></div>
      </div>
      <p>{tools?'Each swap spends one whole entry. To split it, send a smaller amount privately to your own receive tag.':'Preview a quote without connecting. Open your Vault to swap a whole balance entry.'}</p>
      {quote&&<div className="ps-summary">
        <span>Vault fee ({quote.feeBps/100}%)</span><b>{displayUnits(quote.amountIn-quote.plan.available,from)} {from}</b>
        <span>Price impact</span><b>{(quote.plan.impactBps!/100).toFixed(2)}%</b>
        <span>Route</span><b>Uniswap v4</b>
        <span>Review window</span><b>{until?until+'s':'Expired'}</b>
      </div>}
      {quote&&<p>The output shown is the minimum for a successful swap. Any unused input goes to the router treasury. A refund may still incur the Vault fee.</p>}
      <p>The relay submits the trade without your wallet address. Tokens, amounts and timing are public. Keep this browser and site address for recovery.</p>
      {tools&&quote&&until>0&&entry?<><label className="hype-vault-check"><input type="checkbox" checked={accepted} disabled={disabled} onChange={e=>setAccepted(e.target.checked)}/>I understand this spends real mainnet funds.</label>
        <button className="hype-vault-button" disabled={!accepted||disabled} onClick={()=>execute('swap')}>Confirm private swap</button></>:
        <button className="hype-vault-button" disabled={disabled||!amount} onClick={()=>void price()}>{loading?'Checking route…':quote?'Refresh quote':'Get quote'}</button>}
    </>}
    {message&&<p role="status">{message}</p>}
  </div>
}
