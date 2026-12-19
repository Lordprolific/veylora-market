import { useMemo, useRef, useState } from 'react'
import { ArrowRight, Download, FileUp, Link2, Plus, Trash2, Users } from 'lucide-react'
import { parsePayroll, payrollTemplate, total, type Payee } from './lib/payroll'
import type { VaultTools } from './Payroll'

type Entry = { id:string; name:string; amount:string; tag:string; delivery:''|'tag'|'link' }
const empty = ():Entry => ({id:crypto.randomUUID(), name:'', amount:'', tag:'', delivery:''})
const cell = (value:string) => '"' + value.replace(/"/g,'""') + '"'

export function PayrollEntry({asset,snapshot,busy,perform,download,review}:VaultTools & {
  download:(csv:string,name:string)=>void; review:(items:Payee[])=>void
}){
  const [manual,setManual]=useState(()=>matchMedia('(max-width: 760px), (pointer: coarse)').matches)
  const [entries,setEntries]=useState<Entry[]>(()=>[empty()])
  const [csv,setCsv]=useState('')
  const [filename,setFilename]=useState('')
  const [readError,setReadError]=useState('')
  const file=useRef<HTMLInputElement>(null)
  const patch=(id:string,value:Partial<Entry>)=>setEntries(old=>old.map(e=>e.id===id?{...e,...value}:e))
  const preview=useMemo(()=>{
    const first=entries[0]
    if(manual ? entries.length===1&&!first.amount&&!first.name&&!first.delivery : !csv.trim())return {items:[],error:''}
    try{
      const data=manual?'name,amount,destination\n'+entries.map(e=>[
        e.name,e.amount,e.delivery==='link'?'LINK':e.tag
      ].map(cell).join(',')).join('\n'):csv
      if(manual){
        for(const [i,e] of entries.entries()){
          if(!e.name.trim()||!e.amount.trim()||!e.delivery||(e.delivery==='tag'&&!e.tag.trim()))
            return {items:[],error:'Complete recipient '+(i+1)+' to review the full list.'}
          if(e.delivery==='tag' && e.tag.trim()==='LINK')throw Error('Choose Claim link to generate a link.')
        }
      }
      const items=parsePayroll(data,asset)
      if(items.some(r=>r.destination===snapshot.receiveTag))throw Error('Remove your own Vault from this payroll.')
      return {items,error:''}
    }catch(error){
      const message=(error as Error).message
      return {items:[],error:manual?message.replace(/^Row (\d+)\./,(_,n)=>'Recipient '+(Number(n)-1)+'.'):message}
    }
  },[manual,csv,entries,asset,snapshot.receiveTag])
  const {items,error}=preview
  const links=items.filter(r=>r.destination==='LINK').length
  return <div className="pr-entry">
    <div className="pr-method" role="group" aria-label="Entry method">
      <button type="button" disabled={busy} aria-pressed={manual} onClick={()=>setManual(true)}><Users/>Manual entry</button>
      <button type="button" disabled={busy} aria-pressed={!manual} onClick={()=>setManual(false)}><FileUp/>Import CSV</button>
    </div>
    {manual?<>{entries.map((e,i)=><div className="pr-person" key={e.id} role="group" aria-label={'Recipient '+(i+1)}>
      <div className="pr-line"><strong>Recipient {String(i+1).padStart(2,'0')}</strong>
        {entries.length>1&&<button type="button" aria-label={'Remove recipient '+(i+1)} disabled={busy} onClick={()=>setEntries(old=>old.filter(r=>r.id!==e.id))}><Trash2/></button>}
      </div>
      <div className="pr-fields">
        <label>Name<input autoComplete="off" placeholder="Name or ID" maxLength={64} disabled={busy} value={e.name} onChange={ev=>patch(e.id,{name:ev.target.value})}/></label>
        <label>Amount · {asset}<input autoComplete="off" inputMode="decimal" placeholder="0.00" maxLength={27} disabled={busy} value={e.amount} onChange={ev=>patch(e.id,{amount:ev.target.value})}/></label>
      </div>
      <label>Delivery<select value={e.delivery} disabled={busy} onChange={ev=>patch(e.id,{delivery:ev.target.value as Entry['delivery'],tag:''})}>
        <option value="" disabled>Choose how to pay</option><option value="tag">Private inbox</option><option value="link">Claim link</option>
      </select></label>
      {e.delivery==='tag'&&<label>Receive tag<input spellCheck={false} autoCapitalize="off" autoComplete="off" placeholder="Paste VeyLora receive tag" disabled={busy} value={e.tag} onChange={ev=>patch(e.id,{tag:ev.target.value})}/></label>}
      {e.delivery==='link'&&<p><Link2/> Share privately. Anyone with this link can claim it.</p>}
    </div>)}
      <button className="pr-add" type="button" disabled={busy||entries.length>=100} onClick={()=>setEntries(old=>[...old,empty()])}><Plus/>Add recipient</button>
    </>:<>
      <p>Replace or delete all example rows. Use the recipient’s receive tag for direct delivery or LINK for a claim link. Up to 100 recipients.</p>
      <button type="button" onClick={()=>download(payrollTemplate(asset),'VeyLora-payroll-'+asset+'-template')}><Download/>Download CSV template</button>
      <input ref={file} hidden type="file" accept=".csv,text/csv" aria-label="CSV file" disabled={busy} onChange={ev=>{
        const f=ev.target.files?.[0];ev.target.value=''
        if(!f)return
        setCsv('');setReadError('');setFilename('')
        perform(async active=>{
          try{
            if(f.size>400000)throw Error('Split this file into smaller batches.')
            const data=await f.text()
            if(!data.trim())throw Error('The file is empty.')
            if(active()){setCsv(data);setFilename(f.name)}
          }catch(e){if(active())setReadError((e as Error).message)}
        })
      }}/>
      <button className="pr-add" type="button" disabled={busy} onClick={()=>file.current?.click()}><FileUp/>{filename||'Upload CSV'}</button>
      {readError&&<p role="alert">{readError}</p>}
      <label>CSV data<textarea spellCheck={false} autoCapitalize="off" disabled={busy} rows={4} maxLength={400000} value={csv} placeholder="Paste CSV here or upload a file" onChange={e=>{setCsv(e.target.value);setFilename('');setReadError('')}}/></label>
    </>}
    <div className="pr-total" aria-live="polite">
      <div className="pr-line"><span>Total payout</span><span>{items.length} {items.length===1?'recipient':'recipients'}</span></div>
      <strong>{items.length?total(items,asset):'—'} <small>{asset}</small></strong>
      {items.length>0&&<div className="pr-breakdown">{items.map(r=><div className="pr-line" key={r.name}><span>{r.name} · {r.destination==='LINK'?'Link':'Inbox'}</span><b>{r.amount}</b></div>)}</div>}
      {links>0&&!manual&&<small>{links} single-use {links===1?'link':'links'}. Share privately.</small>}
      {error&&<small>{error}</small>}
    </div>
    <button type="button" className="hype-vault-button" disabled={busy||!items.length} onClick={()=>review(items)}>Review payroll<ArrowRight/></button>
  </div>
}
