import { useState } from 'react'
import { formatUnits, type Address } from 'viem'
import { canonicalName, feeCents, terms } from './lib/username-pricing'
import { namesLive, registerName, reviewName, type NameReview } from './lib/username-registry'
import type { Provider } from './lib/elysium-market-auth'
import type { VaultPaymentAsset } from './lib/vault-payment-assets'
import './usernames.css'

type Props = { account:string|null; provider?:Provider; tag?:string; asset:VaultPaymentAsset; disabled:boolean }
export default function Usernames({account,provider,tag,asset,disabled}:Props) {
  const [raw,setRaw] = useState('')
  const [months,setMonths] = useState(12)
  const [review,setReview] = useState<NameReview>()
  const [busy,setBusy] = useState(false)
  const [status,setStatus] = useState('')
  const name = canonicalName(raw)
  function clear() { setReview(undefined); setStatus('') }
  async function run(linkOnly=false) {
    if (!namesLive || !account || !provider || !tag || !name || busy || disabled) return
    setBusy(true)
    setStatus('')
    try {
      if (!review) {
        setReview(await reviewName(name,months,account as Address))
        return
      }
      await registerName(provider,review,asset,tag,linkOnly)
      setStatus('@'+name+' is linked to your '+asset+' receive tag.')
      setReview(undefined)
    } catch (err) {
      setStatus(review ? 'Check wallet activity and any remaining approval before retrying. Confirmation failed.'
        : err instanceof Error && err.message === 'This username is taken.' ? err.message : 'Unable to verify availability or a current price.')
      setReview(undefined)
    } finally { setBusy(false) }
  }
  return <section className="hype-vault-form vy-names" aria-label="VeyLora usernames">
    <div><b>VeyLora usernames</b><p>Receive {asset} with a name people remember.</p></div>
    <label>Username<input value={raw} placeholder="@prolific" autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={busy}
      onChange={e=>{clear();setRaw(e.target.value)}}/></label>
    {raw && !name && <p>Use 1 to 32 letters (a–z) or numbers.</p>}
    <div className="vy-name-terms">{terms.map(([duration,label])=>
      <button type="button" key={duration} disabled={busy} aria-pressed={duration===months} onClick={()=>{clear();setMonths(duration)}}>
        {label}<strong>${(feeCents(name || 'chief',duration)/100).toFixed(2)}</strong>
      </button>)}</div>
    <p>{name ? '@'+name : '5+ characters'} · Pay in $VeyLora. Names under 5 characters cost more.</p>
    {!namesLive ? <p>Pricing preview only. Registration is closed.</p> :
      !tag || !account || !provider ? <p>Open your Vault with a connected wallet to register.</p> :
      <>
        {review && <>
          <p>{review.renewal ? 'Expires '+new Date(Number(review.expiry)*1000).toLocaleDateString() : 'Available'} · {formatUnits(review.cost,18)} $VeyLora plus gas</p>
          <p>This publicly links your wallet, username and {asset} receive tag. Existing links for this asset will be replaced. Fees go to the treasury. No automatic renewal.</p>
          {review.renewal && <button type="button" disabled={disabled || busy} onClick={()=>void run(true)}>Update {asset} tag only · Gas only</button>}
        </>}
        <button className="hype-vault-button" type="button" disabled={!name || disabled || busy} onClick={()=>void run()}>
          {busy ? 'Confirming…' : !review ? 'Check availability and price' : review.renewal ? 'Renew and link tag' : 'Register and link tag'}
        </button>
      </>}
    <p role="status">{status}</p>
  </section>
}
