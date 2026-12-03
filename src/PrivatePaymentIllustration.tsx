import { useEffect, useRef, useState } from 'react'
import { Check, LockKeyhole, ReceiptText } from 'lucide-react'
import './private-payment-illustration.css'

export default function PrivatePaymentIllustration() {
  const figure = useRef<HTMLElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    if (window.location.hash === '#private-payments' && figure.current && figure.current.getBoundingClientRect().top >= window.innerHeight) {
      figure.current.scrollIntoView({ block: 'start', behavior: 'instant' })
    }
    if (!stage.current || !('IntersectionObserver' in window)) return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.15 })
    observer.observe(stage.current)
    return () => observer.disconnect()
  }, [])

  return <figure ref={figure} className="private-pay" id="private-payments" aria-labelledby="private-pay-title" aria-describedby="private-pay-caption">
    <div className="private-pay-heading">
      <div><span className="private-pay-kicker">VAULT CONCEPT</span>
        <h3 id="private-pay-title">Private payments</h3>
      </div>
      <button className="private-pay-motion" type="button" onClick={() => setPaused(value => !value)}>
        {paused ? 'Play animation' : 'Pause animation'}
      </button>
    </div>
    <div ref={stage} className="private-pay-stage" data-playing={visible && !paused}>
      <svg className="private-pay-diagram" viewBox="0 0 480 146" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="vey-pay-line" x1="34" y1="73" x2="446" y2="73" gradientUnits="userSpaceOnUse">
            <stop stopColor="#64e8ff"/><stop offset=".49" stopColor="#a994ff"/><stop offset="1" stopColor="#cbbdff"/>
          </linearGradient>
          <radialGradient id="vey-pay-core">
            <stop stopColor="#533db1" stopOpacity=".85"/><stop offset="1" stopColor="#111431"/>
          </radialGradient>
          <pattern id="vey-pay-grid" width="12" height="12" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r=".8" fill="#a8b4f1" opacity=".22"/>
          </pattern>
          <linearGradient id="vey-pay-fade">
            <stop stopColor="white" stopOpacity="0"/><stop offset=".22" stopColor="white"/><stop offset=".78" stopColor="white"/><stop offset="1" stopColor="white" stopOpacity="0"/>
          </linearGradient>
          <mask id="vey-pay-grid-mask"><rect width="480" height="146" fill="url(#vey-pay-fade)"/></mask>
        </defs>
        <rect x="16" y="8" width="448" height="130" fill="url(#vey-pay-grid)" mask="url(#vey-pay-grid-mask)"/>
        <path d="M36 73H444M79 73l18-18h46l25-25h33m78 0h33l25 25h46l18 18M79 73l18 18h46l25 25h33m78 0h33l25-25h46l18-18" stroke="url(#vey-pay-line)" strokeOpacity=".35"/>
        <path d="M160 73h160M240 14v118" stroke="url(#vey-pay-line)" strokeOpacity=".38" strokeDasharray="2 5"/>
        <circle cx="240" cy="73" r="52" stroke="#9b8deb" strokeOpacity=".34" strokeDasharray="1 5"/>
        <circle className="private-pay-wave" cx="240" cy="73" r="49" stroke="#bca9ff"/>
        <path d="M212 29h56l22 22v44l-22 22h-56l-22-22V51z" fill="url(#vey-pay-core)" stroke="#9c8ce8" strokeOpacity=".8"/>
        <path d="M218 37h44l20 20v32l-20 20h-44l-20-20V57z" stroke="#c7b4ff" strokeOpacity=".25"/>
        <path d="M218 59h9l13 26 13-26h9l-22 37z" fill="#e9e4ff"/>
        <path className="private-pay-scan" d="M211 73h58" stroke="#bcf5ff" strokeWidth="2"/>
        <circle cx="37" cy="73" r="8" fill="#101a34" stroke="#69dcf8"/>
        <circle cx="443" cy="73" r="8" fill="#181831" stroke="#bfabff"/>
        <path className="private-pay-check" d="m439 73 3 3 5-6" stroke="#e9dcff" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
        <g className="private-pay-packet private-pay-packet-in">
          <path d="M16 73h27" stroke="#64e8ff" strokeWidth="2" strokeLinecap="round" opacity=".5"/>
          <circle cx="47" cy="73" r="4" fill="#c5faff"/>
        </g>
        <g className="private-pay-packet private-pay-packet-out">
          <path d="M275 73h21" stroke="#c6b6ff" strokeWidth="2" strokeLinecap="round" strokeDasharray="2 4"/>
          <path d="m302 68 5 5-5 5-5-5z" fill="#ece4ff"/>
        </g>
      </svg>
      <ol className="private-pay-labels">
        <li><ReceiptText aria-hidden="true" size={16}/><span><b>Payment details</b><small>Sample invoice</small></span></li>
        <li><LockKeyhole aria-hidden="true" size={16}/><span><b>Veylora vault</b><small>Details sealed</small></span></li>
        <li><Check aria-hidden="true" size={16}/><span><b>Public record</b><small>Details hidden</small></span></li>
      </ol>
    </div>
    <figcaption id="private-pay-caption">Illustrative only. Veylora’s private payments aren’t live yet.</figcaption>
  </figure>
}
