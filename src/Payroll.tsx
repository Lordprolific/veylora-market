import { useEffect, useRef, useState } from 'react'
import { parsePayroll, report, today, total, unfinished, type Change, type Payee, type Plan } from './lib/payroll'
import type { HypeVault, HypeVaultSnapshot } from './lib/hype-vault'
import type { VaultPaymentAsset } from './lib/vault-payment-assets'
import './payroll.css'

export type VaultTools = {
  asset:VaultPaymentAsset; snapshot:HypeVaultSnapshot; vault:HypeVault; busy:boolean
  perform:(action:(active:()=>boolean)=>Promise<void>)=>void
  update:(patch:Partial<HypeVaultSnapshot>)=>void
}

function download(data:string,name:string){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([data],{type:'text/csv'}))
  a.download=name+'.csv'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}
export function Payroll({asset,snapshot,vault,busy,perform,update,share}:VaultTools & {share:(hash:string,ticket:string)=>void}){
  const [csv,setCsv]=useState('')
  const [draft,setDraft]=useState<Plan>()
  const [approved,setApproved]=useState('')
  const [running,setRunning]=useState(false)
  const pause=useRef(false)
  const [date,setDate]=useState(today)
  useEffect(()=>{
    const timer=setInterval(()=>setDate(today()),30000)
    return ()=>{pause.current=true;clearInterval(timer)}
  },[])
  const book=snapshot.payroll??{plans:[],batches:[]}
  const current=book.batches.find(unfinished)
  const summary=(list:Payee[])=><div className="pr-summary"><small>{list.length} recipients · {list.filter(r=>r.destination==='LINK').length} claim links</small><strong>{total(list,asset)} <small>{asset}</small></strong></div>
  function edit(change:Change){
    perform(async active=>{
      const payroll=await vault.editPayroll(change)
      if(!active())return
      update({payroll})
      setApproved('')
      if('save' in change){setDraft(undefined);setCsv('')}
    })
  }
  function pay(){
    if(!current||approved!==current.id)return
    setApproved('')
    perform(async active=>{
      pause.current=false
      setRunning(true)
      try{
        for(const [index,row] of current.rows.entries()){
          if(row.hash)continue
          if(!active()||pause.current||document.hidden)break
          try{await vault.run({type:'payout',id:current.id,index})}
          finally{
            const next=await vault.refresh()
            if(active())update(next)
          }
        }
      }finally{setRunning(false)}
    })
  }
  function rows(items:Payee[],done=false){
    return <div className="pr-list">{items.map(r=>{
      const entry=r.hash && snapshot.outbox.find(e=>e.hash===r.hash)
      return <div key={r.name}><strong>{r.name}</strong><b>{r.amount} {asset}</b>
        {r.destination==='LINK'? <small>{!r.hash?'Anyone with link':entry?'Link ready':'Claimed'}</small>:
          <details><summary>{r.hash?'Sent to inbox':'Inbox'} · {r.destination.slice(-9)}</summary><code>{r.destination}</code></details>}
        {entry && <button disabled={busy} type="button" onClick={()=>share(entry.hash,entry.ticket)}>Copy claim link</button>}
        {r.hash?<small>Confirmed · {r.hash.slice(-8)}</small>:done?<small>Cancelled</small>:null}
      </div>
    })}</div>
  }
  return <div className="hype-vault-form pr">
    <p>Pay from your {asset} Vault. Schedules remind you here in UTC. You approve every run. Keep this browser’s site data.</p>
    {current && <section>
      <strong>{current.due} · {current.rows.filter(r=>r.hash).length} of {current.rows.length} confirmed</strong>
      {summary(current.rows)}
      {rows(current.rows)}
      <p>Remaining · {total(current.rows.filter(r=>!r.hash),asset)} {asset}</p>
      <p>Each payout settles separately. Anyone with a claim link can take that payment. Send each link privately.</p>
      <label className="hype-vault-check"><input type="checkbox" disabled={busy} checked={approved===current.id} onChange={e=>setApproved(e.target.checked?current.id:'')}/>I checked every destination and amount. This spends real funds.</label>
      {running?<button type="button" onClick={()=>{pause.current=true}}>Pause after current payment</button>:<>
        <button type="button" className="hype-vault-button" disabled={busy||approved!==current.id} onClick={pay}>Pay remaining recipients</button>
        <button type="button" disabled={busy} onClick={()=>{if(confirm('Cancel unpaid rows? Confirmed payments cannot be reversed.'))edit({cancel:current.id})}}>Cancel unpaid rows</button></>}
      </section>}
    {book.plans.map(p=><section key={p.id}>
      <strong>{p.end<date?'Expired':p.due<=date?'Payroll due':'Scheduled'} · {p.due}</strong>
      <p>{p.frequency} · {p.rows.length} recipients · {total(p.rows,asset)} {asset} · cap {p.cap} · ends {p.end}</p>
      <details><summary>Recipients</summary>{rows(p.rows)}</details>
      {p.due<=date&&p.end>=date&&!current&&<button type="button" disabled={busy} onClick={()=>edit({start:p.id,due:p.due})}>Review this run</button>}
      <button type="button" disabled={busy} onClick={()=>{if(confirm('Remove this schedule? Existing runs stay available.'))edit({remove:p.id})}}>Remove schedule</button>
    </section>)}
    {book.batches.map((b,i)=><details key={b.id} open={i===0&&!current}><summary>{b.due} · {b.cancelled?'Stopped':unfinished(b)?'In progress':'Confirmed'} · {b.rows.length} rows · {total(b.rows.filter(r=>r.hash),asset)} {asset}</summary>
      {b.rows.some(r=>r.destination==='LINK'&&r.hash&&snapshot.outbox.some(e=>e.hash===r.hash))&&<p>Send each outstanding link privately. Anyone who receives it can claim the payment.</p>}
      {!unfinished(b)&&rows(b.rows,true)}
      <p>Reports contain names, amounts and public transaction hashes. Keep them private.</p>
      <button type="button" onClick={()=>download(report(b,asset),'Payroll-'+asset+'-'+b.due)}>Export CSV report</button>
    </details>)}
    {!current&&<section>
      <strong>New payroll · {asset}</strong>
      {!draft?<><p>Use a unique name, an amount and a receive tag. Enter LINK for a single-use claim link. Up to 100 rows.</p>
        <button type="button" onClick={()=>download('name,amount,destination\r\n','VeyLora-payroll-template')}>Download CSV template</button>
        <label>Upload CSV<input disabled={busy} type="file" accept=".csv,text/csv" onChange={e=>{
          const f=e.target.files?.[0];e.target.value=''
          if(f)perform(async active=>{setCsv('');if(f.size>400000)throw Error('File too large. Split into smaller batches.')
            const data=await f.text();if(active())setCsv(data)})
        }}/></label>
        <label>Or paste CSV<textarea spellCheck={false} autoCapitalize="off" disabled={busy} rows={4} maxLength={400000} value={csv} placeholder={'name,amount,destination\nAlex,0.01,LINK'} onChange={e=>setCsv(e.target.value)}/></label>
        <button className="hype-vault-button" disabled={busy||!csv.trim()} type="button" onClick={()=>perform(async()=>{
          const rows=parsePayroll(csv,asset)
          if(rows.some(r=>r.destination===snapshot.receiveTag))throw Error('Remove your own Vault from this payroll.')
          setDraft({rows,id:crypto.randomUUID(),due:today(),end:today(),frequency:'once',cap:total(rows,asset),anchor:1})
        })}>Review list</button></>:<>
        {summary(draft.rows)}
        {rows(draft.rows)}
        <label>Frequency<select value={draft.frequency} onChange={e=>setDraft({...draft,frequency:e.target.value as Plan['frequency']})}>
          <option value="once">Once</option><option value="weekly">Weekly</option><option value="fortnightly">Every two weeks</option><option value="monthly">Monthly</option></select></label>
        <label>First run<input type="date" min={date} value={draft.due} onChange={e=>setDraft({...draft,due:e.target.value,end:e.target.value>draft.end?e.target.value:draft.end})}/></label>
        <label>Last eligible date<input type="date" min={draft.due} value={draft.end} onChange={e=>setDraft({...draft,end:e.target.value})}/></label>
        <label>Limit per run in {asset}<input inputMode="decimal" value={draft.cap} onChange={e=>setDraft({...draft,cap:e.target.value})}/></label>
        <p>Nothing is sent when you save. Late runs skip missed intervals. Set a later end date to allow late approval.</p>
        <button type="button" disabled={busy} onClick={()=>edit({save:{...draft,anchor:Number(draft.due.slice(-2))}})} className="hype-vault-button">Save payroll</button>
        <button type="button" disabled={busy} onClick={()=>setDraft(undefined)}>Edit list</button></>}
    </section>}
  </div>
}
