import { useState } from 'react'
import '@fontsource-variable/inter-tight/wght.css'
import './homepage.css'
import HypeReveal from './HypeReveal'

const briefs = [
  { name: 'DAO procurement', title: 'Commission a treasury audit', scope: 'Review two treasury contracts and deliver a written risk assessment before the next governance vote.', deadline: 'Five days to quote' },
  { name: 'OTC quotes', title: 'Source a block of tokens', scope: 'Quote a fixed token allocation in one lot. Include the unit price and the proposed settlement window.', deadline: 'One day to quote' },
  { name: 'Web3 services', title: 'Build an indexer for a protocol', scope: 'Index contract events, expose a query endpoint and hand over deployment instructions.', deadline: 'Three days to quote' },
]
const stages = [
  ['Award', 'After the deadline, the buyer can close the request. The lowest eligible offer wins, with the earliest commitment breaking a tie.'],
  ['Payment submitted', 'The buyer submits a transaction ID for the awarded request. A submitted ID records the claim that payment was sent.'],
  ['Network confirmation', 'The verifier checks the transaction against the expected recipient, amount and confirmation requirements.'],
  ['Completion', 'Once payment is confirmed, the buyer can mark the trade complete.'],
]
const questions = [
  ['Who can read my offer?', 'Competing suppliers cannot see your quote through the marketplace. The platform operator can access stored offer data.'],
  ['Can I change an offer?', 'Review the amount and recipient before submitting. The current marketplace has no edit control for a committed offer.'],
  ['What wallet do I need?', 'You can explore the sample without a wallet. To publish a testnet HYPE request, verify an Ethereum-compatible wallet on Elysium Testnet (99801).'],
]
type Listing = { id: string; title: string; closesAt: string; status: string; demo: boolean; category: string; currency: string }

function SampleRequest({ index }: { index: number }) {
  const [supplier, setSupplier] = useState(true)
  const [quote, setQuote] = useState('')
  const [saved, setSaved] = useState('')
  const brief = briefs[index]
  return <div className="brief-pane" data-scroll-reveal="1">
    <div className="brief-mast"><span>Sample request</span><span>Open for offers</span></div>
    <h3>{brief.title}</h3><p>{brief.scope}</p><p className="brief-date">{brief.deadline}</p>
    <div className="role-switch" aria-label="Sample perspective">{['Supplier view', 'Buyer view'].map((name,i)=><button key={name} aria-pressed={supplier === (i===0)} onClick={()=>setSupplier(i===0)}>{name}</button>)}</div>
    {supplier ? <form onSubmit={event=>{event.preventDefault();setSaved(quote)}}>
      <label htmlFor="sample-price">Your illustrative quote (testnet HYPE)</label>
      <div className="quote-row"><input id="sample-price" type="number" step="any" min="0.00000001" required value={quote} placeholder="0.00" onChange={event=>setQuote(event.target.value)}/><button>Save sample quote</button></div>
      <small role="status">{saved ? 'Your saved sample quote: '+saved+' testnet HYPE.' : 'Only in this page. No wallet or funds required.'}</small>
    </form> : <div className="buyer-readout"><b>{saved ? '1 sample offer received' : 'Awaiting sample offers'}</b><p>The request is open. Once bidding closes, the buyer can request an award.</p></div>}
  </div>
}

export default function Homepage({markets, categoryLabel}: {markets: Listing[]; categoryLabel: (category:string)=>string}) {
  const [index,setIndex]=useState(0)
  const open=markets.filter(m=>!m.demo && m.currency === 'HYPE' && m.status.toLowerCase()==='open' && Date.parse(m.closesAt)>Date.now()).slice(0,5)
  return <div className="vey-home">
    <section className="vey-intro"><div><h1>Bid privately,<br/>trade globally</h1><p>Publish testnet HYPE requests and explore the planned private deal workflow.</p><div className="vey-actions"><a className="vey-solid" href="/marketplace">Enter marketplace</a><a href="#sample">Try a sample request</a></div></div><div className="vey-monogram" aria-hidden="true"><img src="/veylora-mark.svg" alt=""/></div><HypeReveal/></section>
    <section id="sample" className="vey-sample"><div data-scroll-reveal="0"><h2>Inside a<br/>sealed request</h2><p>Choose a brief. Make a sample offer as a supplier, then switch to the buyer’s view to follow the same request.</p><div className="brief-types">{briefs.map((b,i)=><button key={b.name} aria-pressed={index===i} onClick={()=>setIndex(i)}>{b.name}</button>)}</div><p className="privacy-note">Competing suppliers cannot read your offer. Platform operators can access stored bids.</p></div><SampleRequest key={index} index={index}/></section>
    <section className="vey-split"><div data-scroll-reveal="0"><h2>From award<br/>to payment</h2><p>A preview of the four planned steps. Live HYPE offers and RFQ settlement are not enabled.</p><a href="/how-it-works">Read how HYPE requests work</a></div><ol className="vey-stages">{stages.map(([title,body], position)=><li key={title} data-scroll-reveal={position}><h3>{title}</h3><p>{body}</p></li>)}</ol></section>
    <section id="requests" className="vey-split"><div data-scroll-reveal="0"><h2>Open HYPE requests</h2><p>Browse testnet briefs from the Elysium marketplace.</p></div><div className="vey-listings" data-scroll-reveal="1">{open.length ? open.map(m=><a key={m.id} href={'/marketplace#request-'+encodeURIComponent(m.id)}><small>{categoryLabel(m.category)}</small><h3>{m.title}</h3><span>Closes {new Date(m.closesAt).toLocaleString()}</span></a>) : <div><h3>No live requests to display</h3><p>Explore a sample brief or publish the first request for your team.</p><a href="#sample">Explore a sample brief</a></div>}</div></section>
    <section className="vey-split"><h2 data-scroll-reveal="0">Before your<br/>first bid</h2><div className="vey-questions" data-scroll-reveal="1">{questions.map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}<div className="vey-actions"><a className="vey-solid" href="/marketplace?action=create">Create a request</a><a href="/marketplace#markets">Browse requests</a></div></div></section>
  </div>
}
