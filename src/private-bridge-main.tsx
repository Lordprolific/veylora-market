import '@fontsource-variable/inter-tight/wght.css'
import { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDown, ArrowLeft, ArrowUpRight, Check, CircleHelp, LockKeyhole, RotateCcw } from 'lucide-react'
import './private-bridge.css'

const routes = [
  { id: 'base-usdc', token: 'USDC', chain: 'Base', amount: '2', output: '0.064' },
  { id: 'arb-eth', token: 'ETH', chain: 'Arbitrum', amount: '0.01', output: '1.080' },
  { id: 'hyper-hype', token: 'HYPE', chain: 'HyperEVM', amount: '1', output: '0.990' },
] as const
type Route = (typeof routes)[number]
type Phase = 'pick' | 'review' | 'done'

function BridgeConcept() {
  const [route, setRoute] = useState<Route>(routes[0])
  const [phase, setPhase] = useState<Phase>('pick')
  const [explorer, setExplorer] = useState(false)
  const title = useRef<HTMLHeadingElement>(null)
  function setStep(next: Phase) {
    setPhase(next)
    requestAnimationFrame(() => title.current?.focus({ preventScroll: true }))
  }

  return <div className="bridge-shell">
    <header className="bridge-header">
      <a className="bridge-brand" href="/"><img src="/veylora-mark.svg" alt="" width="25" height="25"/> Veylora Market</a>
      <span className="bridge-chip">CONCEPT PREVIEW</span>
    </header>
    <main className="bridge-main">
      <div className="bridge-lead">
        <div className="bridge-mono bridge-accent">01 / CROSS-CHAIN FUNDING</div>
        <h1>Private Bridge</h1>
        <p>Start with the asset you already hold. See how funding a private HYPE balance on Elysium could work.</p>
        <div className="bridge-footnote"><CircleHelp size={17} aria-hidden="true"/> Simulation only. No wallet, live quotes, or transactions.</div>
      </div>
      <div className="bridge-grid">
        <section className="bridge-ticket" aria-labelledby="bridge-ticket-title">
          <div className="bridge-ticket-head">
            <div className="bridge-mono bridge-accent">{phase === 'pick' ? '01 / FUND' : phase === 'review' ? '02 / REVIEW' : '03 / RECEIPT'}</div>
            <button type="button" className="bridge-reset" onClick={() => { setRoute(routes[0]); setExplorer(false); setStep('pick') }} aria-label="Reset demo" title="Reset demo"><RotateCcw size={16} aria-hidden="true"/></button>
          </div>
          <h2 id="bridge-ticket-title" tabIndex={-1} ref={title}>{phase === 'pick' ? 'Choose a funding route' : phase === 'review' ? 'Review sample route' : 'Demo complete'}</h2>
          {phase === 'pick' ? <div className="bridge-options">
            <label htmlFor="bridge-route">Pay with</label>
            <select id="bridge-route" value={route.id} onChange={event => setRoute(routes.find(r => r.id === event.target.value) ?? routes[0])}>
              {routes.map(r => <option value={r.id} key={r.id}>{r.token} on {r.chain}</option>)}
            </select>
          </div> : null}
          <dl className="bridge-details">
            <div><dt>{phase === 'done' ? 'Sample input' : 'You send (sample)'}</dt><dd><strong>{route.amount} {route.token}</strong><small>{route.chain}</small></dd></div>
            <div className="bridge-step-arrow" aria-hidden="true"><ArrowDown size={15}/></div>
            <div><dt>{phase === 'done' ? 'Simulated vault credit' : 'You receive (sample)'}</dt><dd><strong>{route.output} HYPE</strong><small>Elysium · Veylora vault</small></dd></div>
          </dl>
          {phase === 'review' ? <p className="bridge-hint">These amounts are illustrative, not a price or evidence that this route is available. Fees and minimums aren’t simulated.</p> : null}
          {phase === 'done' ? <p className="bridge-done" role="status"><Check size={16} aria-hidden="true"/> Simulation complete. No funds moved.</p> : null}
          {phase === 'pick'
            ? <button type="button" className="bridge-primary" onClick={() => setStep('review')}>Review sample route <ArrowUpRight size={18} aria-hidden="true"/></button>
            : phase === 'review'
              ? <div className="bridge-actions"><button type="button" className="bridge-primary" onClick={() => setStep('done')}>Simulate bridge <ArrowUpRight size={18} aria-hidden="true"/></button><button type="button" className="bridge-back" onClick={() => setStep('pick')}><ArrowLeft size={16} aria-hidden="true"/> Back</button></div>
              : <button type="button" className="bridge-primary" onClick={() => setStep('pick')}>Try another route <RotateCcw size={17} aria-hidden="true"/></button>}
        </section>
        <section className="bridge-visibility" aria-labelledby="bridge-visibility-title">
          <div className="bridge-mono bridge-accent">02 / VISIBILITY</div>
          <h2 id="bridge-visibility-title">What others could see</h2>
          <div className="bridge-segments" role="group" aria-label="Example visibility">
            <button type="button" aria-pressed={!explorer} onClick={() => setExplorer(false)}>Your view</button>
            <button type="button" aria-pressed={explorer} onClick={() => setExplorer(true)}>Public explorer</button>
          </div>
          <dl className="bridge-record" aria-live="polite">
            <div><dt>{route.token === 'HYPE' ? 'Bridged asset' : 'Swap assets'}</dt><dd>{route.token === 'HYPE' ? 'HYPE' : route.token + ' → HYPE'}</dd></div>
            <div><dt>Sample amounts</dt><dd>{route.amount} → {route.output}</dd></div>
            <div><dt>{explorer ? 'Swap submitted by' : 'Destination'}</dt><dd>{explorer ? 'Relay, not trader wallet¹' : 'Your Veylora vault'}</dd></div>
            {explorer ? <div><dt>Funding wallet</dt><dd>May be visible on {route.chain}</dd></div> : null}
            <div><dt>{explorer ? 'Personal vault balance' : 'Vault credit'}</dt><dd>{explorer ? <span className="bridge-sealed"><LockKeyhole size={14} aria-hidden="true"/> Not displayed¹</span> : `${route.output} HYPE (sample)`}</dd></div>
          </dl>
          <p className="bridge-hint">¹ Intended design, not a verified privacy guarantee. Funding can still expose a source wallet, and matching amounts or timing may link activity.</p>
        </section>
      </div>
      <footer className="bridge-footer"><span>VEYLORA MARKET</span><a href="/#private-payments">Explore the payment concept <ArrowUpRight size={14} aria-hidden="true"/></a></footer>
    </main>
  </div>
}
createRoot(document.getElementById('root')!).render(<BridgeConcept/>)
