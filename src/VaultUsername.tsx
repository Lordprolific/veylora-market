import { useState } from 'react'
import { fingerprint, type NameClient } from './lib/vault-names'
import type { VaultPaymentAsset } from './lib/vault-payment-assets'

type Quote = Awaited<ReturnType<NameClient['quote']>>
export function VaultUsername({client,asset,tag,busy,run}:{
  client:NameClient;asset:VaultPaymentAsset;tag:string;busy:boolean
  run:(action:()=>Promise<void>)=>Promise<void>
}) {
  const [name,setName]=useState('')
  const [months,setMonths]=useState(12)
  const [review,setReview]=useState<Quote|null>(null)
  const [status,setStatus]=useState('')
  function clear(){ setReview(null);setStatus('') }
  function inspect(link=false) {
    clear()
    void run(async()=>setReview(await client.quote(name,months,tag,link)))
  }
  return <details className="vault-username">
    <summary>Register or renew a username</summary>
    <div className="hype-vault-form">
      <p>Receive private payments as @name. Registration publicly links your wallet, username and receive tag. Keep this browser’s site data. A username cannot restore your Vault.</p>
      <label>Username<input disabled={busy} value={name} maxLength={21} placeholder="@yourname" autoComplete="off" autoCapitalize="none" spellCheck={false}
        onChange={e=>{clear();setName(e.target.value)}}/></label>
      <label>Registration term<select disabled={busy} value={months} onChange={e=>{clear();setMonths(Number(e.target.value))}}>
        <option value={6}>6 months (182½ days)</option><option value={12}>1 year (365 days)</option><option value={24}>2 years (730 days)</option>
      </select></label>
      <button type="button" disabled={busy||!name} onClick={()=>inspect()}>Check availability and price</button>
      {review && <>
        <strong>{review.action} @{review.name} · {review.display} + gas</strong>
        {review.action!=='Register' && <p>Current expiry {new Date(Number(review.expiry)*1000).toUTCString()}</p>}
        {review.action==='Renew' && <p>Renewal keeps the existing receive tags. {review.tag===tag?'This Vault is linked.':'This Vault is not linked.'}</p>}
        {review.action==='Renew' && review.tag!==tag && review.expiry>review.now &&
          <button type="button" disabled={busy} onClick={()=>inspect(true)}>Review linking this {asset} Vault</button>}
        {review.action!=='Renew' && <p>{review.tag?'Replace the existing':'Link this'} {asset} receive tag. Fingerprint <code>{fingerprint(tag)}</code></p>}
        <p>Payments stop at expiry. Only you can renew for the following 30 days. After that someone else can register the name.</p>
        {review.action==='Register' && <p>Keep this page open for token approval, commitment and registration. Each transaction uses gas.</p>}
        <button className="hype-vault-button" type="button" disabled={busy} onClick={()=>void run(async()=>{
          setReview(null)
          setStatus('Checking registration…')
          try {
            const result=await client.checkout(review,setStatus)
            setStatus('@'+result.name+' active until '+new Date(Number(result.expiry)*1000).toUTCString()+'. '+(result.tag===tag?asset+' linked.':'Check your receive tags.'))
          } catch (e) { setStatus('Check wallet activity and any outstanding approval before retrying.');throw e }
        })}>Confirm {review.action.toLowerCase()} in wallet</button>
      </>}
      <p role="status">{status}</p>
    </div>
  </details>
}
