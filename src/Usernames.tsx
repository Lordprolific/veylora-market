import { useEffect, useState } from 'react'
import { formatUnits, type Address } from 'viem'
import { canonicalName, feeCents, terms } from './lib/username-pricing'
import { lookupName, NameTaken, namesLive, registerName, reviewName, type NameReview } from './lib/username-registry'
import type { Provider } from './lib/elysium-market-auth'
import type { VaultPaymentAsset } from './lib/vault-payment-assets'
import './usernames.css'

type Availability = 'available' | 'taken' | 'owned' | 'error' | 'checking'
declare const __VEY_USERNAME_DEMO__: boolean
const demo = !namesLive && (import.meta.env.DEV || __VEY_USERNAME_DEMO__)
type Props = { account:string|null; provider?:Provider; tag?:string; asset:VaultPaymentAsset; disabled:boolean }
export default function Usernames({account,provider,tag,asset,disabled}:Props) {
  const [raw,setRaw] = useState('')
  const [months,setMonths] = useState(12)
  const [review,setReview] = useState<NameReview>()
  const [busy,setBusy] = useState(false)
  const [status,setStatus] = useState('')
  const name = canonicalName(raw)
  const [attempt,retry] = useState(0)
  const [result,setResult] = useState<{key:string; state:Availability}>()
  const key = JSON.stringify([name,account,attempt])
  const state = result?.key === key ? result.state : 'checking'
  const canProceed = state === 'available' || state === 'owned'
  useEffect(() => {
    if (!name || (!namesLive && !demo)) return
    let active = true
    const timer = setTimeout(async () => {
      try {
        const next = demo ? (name === 'example' ? 'taken' : 'available') : (await lookupName(name,account)).state
        if (active) setResult({key,state:next})
      } catch {
        if (active) setResult({key,state:'error'})
      }
    },350)
    return () => { active = false; clearTimeout(timer) }
  },[key,name,account])
  function clear() { setReview(undefined); setStatus('') }
  async function run(linkOnly=false) {
    if (!canProceed || !namesLive || !account || !provider || !tag || !name || busy || disabled) return
    setBusy(true)
    setStatus('')
    try {
      if (!review) {
        setReview(await reviewName(name,months,account as Address))
        return
      }
      await registerName(provider,review,asset,tag,linkOnly)
      retry(n=>n+1)
      setStatus('@'+name+' is linked to your '+asset+' receive tag.')
      setReview(undefined)
    } catch (err) {
      if (err instanceof NameTaken) {
        setResult({key,state:'taken'})
        if (review) setStatus('Check your wallet for any remaining approval.')
      } else {
        retry(n=>n+1)
        setStatus(review ? 'Confirmation failed. Check wallet activity and approvals before retrying.'
          : 'Unable to verify availability or a current price.')
      }
      setReview(undefined)
    } finally { setBusy(false) }
  }
  return <section className="hype-vault-form vy-names" aria-label="VeyLora usernames">
    <div><b>VeyLora usernames</b><p>Receive {asset} with a name people remember.</p></div>
    <label>Username<input value={raw} placeholder="@prolific" autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={busy}
      onChange={e=>{clear();setResult(undefined);setRaw(e.target.value)}}/></label>
    {raw && !name && <p>Use 1 to 32 letters (a–z) or numbers.</p>}
    <div aria-live="polite" aria-atomic="true">
      {name && (namesLive || demo) && <p>{demo && 'Demo · '}{state === 'checking' ? 'Checking @'+name+'…'
        : state === 'error' ? 'Could not verify availability.'
        : state === 'taken' ? '@'+name+' is taken. Try another name.'
        : state === 'owned' ? 'You own @'+name+'.' : '@'+name+' is available.'}</p>}
      {name && (state === 'error' || state === 'taken') && namesLive &&
        <button type="button" disabled={busy} onClick={()=>{clear();retry(n=>n+1)}}>Check again</button>}
    </div>
    <div className="vy-name-terms">{terms.map(([duration,label])=>
      <button type="button" key={duration} disabled={busy} aria-pressed={duration===months} onClick={()=>{clear();setMonths(duration)}}>
        {label}<strong>${(feeCents(name || 'chief',duration)/100).toFixed(2)}</strong>
      </button>)}</div>
    <p>{name ? '@'+name : '5+ characters'} · Pay in $VeyLora. Names under 5 characters cost more.</p>
    {!namesLive ? <p>{demo ? 'Sample results only. Try @example for a taken name. No names are reserved.' : 'Explore pricing now. Registration and availability checks are coming soon.'}</p> :
      !tag || !account || !provider ? <p>Open your Vault with a connected wallet to register.</p> :
      <>
        {review && <>
          <p>{review.renewal ? 'Expires '+new Date(Number(review.expiry)*1000).toLocaleDateString() : 'Available'} · {formatUnits(review.cost,18)} $VeyLora plus gas</p>
          <p>This publicly links your wallet, username and {asset} receive tag. Existing links for this asset will be replaced. Fees go to the treasury. No automatic renewal.</p>
          {review.renewal && <button type="button" disabled={disabled || busy} onClick={()=>void run(true)}>Update {asset} tag only · Gas only</button>}
        </>}
        <button className="hype-vault-button" type="button" disabled={!name || !canProceed || disabled || busy} onClick={()=>void run()}>
          {busy ? 'Confirming…' : !review ? 'Review price' : review.renewal ? 'Renew and link tag' : 'Register and link tag'}
        </button>
      </>}
    <p role="status">{status}</p>
  </section>
}
