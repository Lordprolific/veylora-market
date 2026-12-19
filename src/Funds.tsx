import {useState} from 'react'
import type {VaultTools} from './Payroll'

export function Funds({vault,asset,perform,busy}:VaultTools){
  const [amount,setAmount]=useState('')
  const [label,setLabel]=useState('')
  const [code,setCode]=useState('')
  const [message,setMessage]=useState('')
  const [verify,setVerify]=useState(false)
  function reset(){setCode('');setMessage('')}
  return <div className="hype-vault-form pr">
    <p>Agree on a minimum and a unique deal reference privately. A proof lasts 15 minutes. It does not identify the holder or reserve funds.</p>
    <label>Action<select disabled={busy} value={verify?'check':'make'} onChange={e=>{reset();setVerify(e.target.value==='check')}}>
      <option value="make">Create a proof</option><option value="check">Verify a proof</option></select></label>
    <label>Minimum in {asset}<input disabled={busy} inputMode="decimal" value={amount} onChange={e=>{reset();setAmount(e.target.value)}}/></label>
    <label>Counterparty and unique reference<input disabled={busy} value={label} maxLength={80} placeholder="Desk-8274-A" onChange={e=>{reset();setLabel(e.target.value)}}/></label>
    <p>The proof reveals the threshold and up to four spend identifiers. Anyone with it can track when those entries are spent. Verification checks them with the network.</p>
    {(verify||code)&&<label>Proof code<textarea disabled={busy} rows={4} maxLength={8192} readOnly={!verify} spellCheck={false} value={code} onChange={e=>{setMessage('');setCode(e.target.value)}} onFocus={e=>{if(!verify)e.target.select()}}/></label>}
    <button className="hype-vault-button" disabled={busy||!amount||!label||(verify&&!code)} onClick={()=>perform(async active=>{
      setMessage('')
      if(!verify)setCode('')
      const result=await vault.funds(amount,label,verify?code:undefined)
      if(!active())return
      if(typeof result==='string')setCode(result)
      else setMessage('Verified at '+new Date().toLocaleTimeString()+'. Expires at '+new Date(result*1000).toLocaleTimeString()+'. Recheck before trading.')
    })}>{verify?'Verify against Vault':'Create proof'}</button>
    {!verify&&code&&<button onClick={()=>void navigator.clipboard.writeText(code).then(()=>setMessage('Proof copied.'),()=>setMessage('Select the code and copy manually.'))}>Copy proof</button>}
    <p role="status">{message}</p>
  </div>
}
