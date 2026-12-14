import '@fontsource-variable/inter-tight/wght.css'
import './homepage.css'
import PrivatePaymentIllustration from './PrivatePaymentIllustration'
import HypeReveal from './HypeReveal'
import OpenHypeRequests, { type Listing } from './OpenHypeRequests'

const stages = [
  ['Award', 'After the deadline, the buyer can close the request. The lowest eligible offer wins, with the earliest commitment breaking a tie.'],
  ['Payment submitted', 'The buyer submits a transaction ID for the awarded request. A submitted ID records the claim that payment was sent.'],
  ['Network confirmation', 'The verifier checks the transaction against the expected recipient, amount and confirmation requirements.'],
  ['Completion', 'Once payment is confirmed, the buyer can mark the trade complete.'],
]
const questions = [
  ['Who can read my offer?', 'Competing suppliers cannot see your quote through the marketplace. The platform operator can access stored offer data.'],
  ['Can I change an offer?', 'Review the amount and recipient before submitting. The current marketplace has no edit control for a committed offer.'],
  ['What wallet do I need?', 'You can browse requests without a wallet. To publish a HYPE request, verify an Ethereum-compatible wallet on Elysium Mainnet (99901).'],
]

export default function Homepage({markets, categoryLabel}: {markets: Listing[]; categoryLabel: (category:string)=>string}) {
  const open=markets.filter(m=>!m.demo && m.currency === 'HYPE' && m.status.toLowerCase()==='open' && Date.parse(m.closesAt)>Date.now()).slice(0,5)
  return <div className="vey-home">
    <section className="vey-intro"><div><h1>Bid privately,<br/>trade globally</h1><p>Publish HYPE requests and make private payments on Elysium Mainnet.</p><div className="vey-actions"><a className="vey-solid" href="/marketplace">Enter marketplace</a><a href="/vault">Open Vault</a></div></div><div className="vey-monogram" aria-hidden="true"><img src="/veylora-mark.svg" alt=""/></div><HypeReveal/></section>
    <section className="vey-split vey-award"><div data-scroll-reveal="0"><h2>From award<br/>to payment</h2><p>Planned settlement workflow. Live HYPE offers and RFQ settlement are not enabled.</p><a href="/how-it-works">Read how HYPE requests work</a></div><ol className="vey-stages">{stages.map(([title,body], position)=><li key={title} data-scroll-reveal={position}><h3>{title}</h3><p>{body}</p></li>)}</ol><PrivatePaymentIllustration/></section>
    <OpenHypeRequests listings={open} categoryLabel={categoryLabel} />
    <section className="vey-split"><h2 data-scroll-reveal="0">Before your<br/>first bid</h2><div className="vey-questions" data-scroll-reveal="1">{questions.map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}<div className="vey-actions"><a className="vey-solid" href="/marketplace?action=create">Create a request</a><a href="/marketplace#markets">Browse requests</a></div></div></section>
  </div>
}
