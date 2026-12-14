import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Pause, Play } from 'lucide-react'
import './private-payment-illustration.css'

const examples = [
  { ref: '01', title: 'Treasury audit', recipient: 'Audit provider', amount: '2,400' },
  { ref: '02', title: 'OTC block', recipient: 'Trading desk', amount: '8,500' },
  { ref: '03', title: 'Data indexing', recipient: 'Infra team', amount: '1,750' },
  { ref: '04', title: 'Research mandate', recipient: 'Research team', amount: '1,200' },
  { ref: '05', title: 'Protocol review', recipient: 'Risk contributor', amount: '3,600' },
]

type Example = (typeof examples)[number]

function Receipt({ record, sealed }: { record: Example; sealed: boolean }) {
  return <div className="payment-receipt">
    <div className="payment-receipt-meta"><span>PAYMENT</span><span>{record.ref}</span></div>
    <div className="payment-receipt-title">{record.title}</div>
    <div className="payment-receipt-row"><span>Recipient</span>{sealed ? <i className="payment-redaction"/> : <span>{record.recipient}</span>}</div>
    <div className="payment-receipt-row"><span>Amount</span>{sealed ? <i className="payment-redaction payment-redaction-amount"/> : <span>{record.amount} HYPE</span>}</div>
  </div>
}

export default function PrivatePaymentIllustration() {
  const figure = useRef<HTMLElement>(null)
  const [paused, setPaused] = useState<boolean | null>(null)

  useEffect(() => {
    if (window.location.hash === '#private-payments' && figure.current && figure.current.getBoundingClientRect().top >= window.innerHeight) {
      figure.current.scrollIntoView({ block: 'start', behavior: 'instant' })
    }
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setPaused(value => preference.matches ? true : value)
    sync()
    preference.addEventListener('change', sync)
    return () => preference.removeEventListener('change', sync)
  }, [])

  return <figure ref={figure} className="payment-ledger" id="private-payments" aria-labelledby="private-pay-title" aria-describedby="private-pay-description">
    <div className="payment-ledger-heading">
      <div>
        <span className="payment-ledger-eyebrow">PAYMENT ILLUSTRATION</span>
        <h3 id="private-pay-title">Private payments</h3>
      </div>
      <button className="payment-ledger-toggle" aria-label={paused ? 'Play payment animation' : 'Pause payment animation'}
        type="button" onClick={() => setPaused(value => !value)}>
        {paused ? <Play size={14} aria-hidden="true"/> : <Pause size={14} aria-hidden="true"/>}
        {paused ? 'Play' : 'Pause'}
      </button>
    </div>
    <span className="payment-ledger-sr" id="private-pay-description">Illustrative receipts compare payment details with a public view where recipient and amount are redacted.</span>
    <div className="payment-ledger-visual" aria-hidden="true">
      <div className="payment-ledger-key"><span>Payment details</span><ArrowRight size={13}/><span>Public view</span></div>
      <div className="payment-ledger-window" data-paused={paused === true} data-override={paused === false}>
        {[false, true].map(sealed => <div key={String(sealed)} className={'payment-ledger-layer' + (sealed ? ' payment-ledger-layer-sealed' : '')}>
          <div className="payment-ledger-track">
            {[...examples, ...examples].map((record, i) => <div className="payment-ledger-cell" key={i}><Receipt record={record} sealed={sealed}/></div>)}
          </div>
        </div>)}
        <div className="payment-ledger-seam"/>
        <div className="payment-ledger-still"><Receipt record={examples[0]} sealed={false}/><Receipt record={examples[0]} sealed/></div>
      </div>
    </div>
  </figure>
}
