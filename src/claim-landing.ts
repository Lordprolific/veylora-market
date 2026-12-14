import '@fontsource-variable/inter-tight/wght.css'
import { resolveClaimShare, type ClaimShareKind } from './lib/claim-share'
import { isVaultPaymentHash, presentVaultEntry } from './lib/hype-payment-links'
import './claim-card.css'
import './claim-landing.css'

const kind: ClaimShareKind = window.location.pathname.replace(/\/$/,'').endsWith('/giveaway') ? 'giveaway' : 'claim'
let fragment = window.location.hash.slice(1)
const status = document.getElementById('claim-status')!
const retry = document.getElementById('claim-retry') as HTMLButtonElement
const review = document.getElementById('claim-loading')!
// Scrub before loading the app, analytics, or making a link lookup.
window.history.replaceState(null,'',window.location.pathname)
async function open() {
  retry.hidden=true
  status.textContent='Opening your claim…'
  try {
    if (!fragment) throw new Error('This link is incomplete. Ask the sender for the full claim link.')
    const legacy = '#' + fragment
    let entry:string
    if (isVaultPaymentHash(legacy)) {
      if (!legacy.startsWith('#vault/'+kind+'/')) throw new Error('This link is incomplete. Ask the sender to copy it again.')
      entry=legacy
    } else {
      const ticket=await resolveClaimShare(kind,fragment)
      entry='#vault/'+kind+'/'+encodeURIComponent(ticket)
    }
    presentVaultEntry(entry)
    fragment=''
    review.hidden=true
    await import('./main')
  } catch (error) {
    status.textContent=error instanceof Error && error.name !== 'TimeoutError' && error.name !== 'TypeError'
      ? error.message : 'Could not open the claim right now. Try again.'
    retry.hidden=!fragment
    review.hidden=false
  }
}
retry.addEventListener('click',()=>void open())
void open()
