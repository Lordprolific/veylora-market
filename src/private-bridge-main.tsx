import '@fontsource-variable/inter-tight/wght.css'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDown, ArrowUpRight, Check, CircleHelp, RotateCcw } from 'lucide-react'
import { formatEther } from 'viem'
import type { Hash } from 'viem'
import {
  TARGET_EXPLORER, TESTNET_BRIDGE_URL, pollNativeBridge, trackNativeWithdrawal, validSourceHash,
} from './lib/elysium-bridge-tracker'
import type { BridgeResult } from './lib/elysium-bridge-tracker'
import './private-bridge.css'

const SESSION_KEY = 'vey.elysium-testnet.bridge.source.v1'

type Direction = 'deposit' | 'withdraw'

function savedHash(key: string): Hash | null {
  try {
    const value = sessionStorage.getItem(key)
    return value && validSourceHash(value) ? value : null
  } catch {
    return null
  }
}

const stateCopy: Record<BridgeResult['state'], string> = {
  'source-pending': 'No source receipt yet. If this persists, check that your hash is from HyperEVM Testnet (998).',
  'source-failed': 'The HyperEVM Testnet transaction reverted. No bridge deposit was credited from it.',
  unsupported: 'The source receipt does not contain a single supported native HYPE deposit. Token swaps, retryable routes, and batches are not verified here.',
  unavailable: 'The chain data could not be verified. Check the explorer or try again; don’t send again just because this check is unavailable.',
  'destination-pending': 'Source deposit verified. Waiting for the corresponding Elysium Testnet receipt.',
  'destination-failed': 'The corresponding Elysium Testnet transaction reverted. No wallet credit was verified.',
  'withdrawal-pending': 'Withdrawal confirmed on Elysium. It has not been claimed on HyperEVM. Check Kinetiq for when it becomes claimable.',
  'withdrawal-claimed': 'The canonical HyperEVM Testnet outbox confirms this withdrawal was claimed.',
  'wallet-confirmed': 'Elysium Testnet wallet delivery confirmed. This has not funded a private vault balance.',
}

function BridgeTracker({ direction, choose }: { direction: Direction; choose: (value: Direction) => void }) {
  const reverse = direction === 'withdraw'
  const sourceName = reverse ? 'Elysium Testnet' : 'HyperEVM Testnet'
  const key = reverse ? SESSION_KEY + '.withdraw' : SESSION_KEY
  const [hash, setHash] = useState(() => savedHash(key))
  const [input, setInput] = useState(() => savedHash(key) ?? '')
  const [result, setResult] = useState<BridgeResult | null>(null)
  const [automaticCheckQueued, setAutomaticCheckQueued] = useState(false)
  const [revision, refresh] = useState(0)
  const [inputError, setInputError] = useState(false)

  useEffect(() => {
    if (!hash) return
    return pollNativeBridge(hash, (next, queued) => {
      setResult(next)
      setAutomaticCheckQueued(queued)
    }, reverse ? { lookup: trackNativeWithdrawal } : undefined)
  }, [hash, revision, reverse])

  function check() {
    const source = input.trim()
    if (!validSourceHash(source)) {
      setInputError(true)
      return
    }
    setInputError(false)
    try { sessionStorage.setItem(key, source) } catch { /* Tracking still works in this view. */ }
    setResult(null)
    setAutomaticCheckQueued(false)
    setHash(source)
    refresh(n => n + 1)
  }

  function clear() {
    try { sessionStorage.removeItem(key) } catch { /* Storage may be unavailable. */ }
    setHash(null)
    setInput('')
    setInputError(false)
    setResult(null)
    setAutomaticCheckQueued(false)
  }

  const canWait = result?.state === 'source-pending' || result?.state === 'destination-pending' || result?.state === 'unavailable'

  const done = result?.state === 'wallet-confirmed' || result?.state === 'withdrawal-claimed'
  const status = reverse && result
    ? result.state === 'source-pending' ? 'No withdrawal receipt yet on Elysium Testnet (99801).'
    : result.state === 'source-failed' ? 'The Elysium Testnet transaction reverted. No withdrawal was initiated.'
    : result.state === 'unsupported' ? 'This receipt does not contain one supported native HYPE withdrawal.'
    : stateCopy[result.state]
    : result ? stateCopy[result.state] : 'Checking ' + sourceName + '…'

  return <div className="bridge-shell">
    <header className="bridge-header">
      <a className="bridge-brand" href="/"><img src="/veylora-mark.svg" alt="" width="25" height="25"/> Veylora Market</a>
      <span className="bridge-chip">TESTNET{import.meta.env.VITE_HYPE_BRIDGE_ENABLED === 'true' ? '' : ' · PREVIEW'}</span>
    </header>
    <main className="bridge-main">
      <div className="bridge-lead">
        <div className="bridge-mono bridge-accent">01 / CROSS-CHAIN FUNDING</div>
        <h1>Testnet Bridge</h1>
        <p>Move native test HYPE between HyperEVM and Elysium. Submit through Kinetiq and verify the transfer here.</p>
        <div className="bridge-footnote"><CircleHelp size={17} aria-hidden="true"/> Bridge transfers are public. Depositing in the private vault is a separate step.</div>
      </div>
      <div className="bridge-grid">
        <section className="bridge-ticket" aria-labelledby="bridge-ticket-title">
          <div className="bridge-mono bridge-accent">01 / FUND</div>
          <h2 id="bridge-ticket-title">Send test HYPE</h2>
          <div className="bridge-segments" role="group" aria-label="Transfer direction">
            <button type="button" aria-pressed={!reverse} onClick={() => choose('deposit')}>To Elysium</button>
            <button type="button" aria-pressed={reverse} onClick={() => choose('withdraw')}>To HyperEVM</button>
          </div>
          <dl className="bridge-details">
            <div><dt>From</dt><dd><strong>{sourceName}</strong><small>Chain {reverse ? 99801 : 998} · native HYPE</small></dd></div>
            <div className="bridge-step-arrow" aria-hidden="true"><ArrowDown size={15}/></div>
            <div><dt>To</dt><dd><strong>{reverse ? 'HyperEVM Testnet' : 'Elysium Testnet'}</strong><small>Chain {reverse ? 998 : 99801} · public wallet</small></dd></div>
          </dl>
          <a className="bridge-primary bridge-link" href={TESTNET_BRIDGE_URL} target="_blank" rel="noopener noreferrer">
            Open Kinetiq testnet bridge <ArrowUpRight size={18} aria-hidden="true"/>
          </a>
          <p className="bridge-hint">{reverse ? 'In Kinetiq, switch the direction to Elysium → HyperEVM. Withdrawals are not instant. Return to Kinetiq to claim on HyperEVM after confirmation; the claim needs HyperEVM gas.' : 'Review the network and recipient in Kinetiq before signing. If you already hold HYPE on Elysium Testnet, you do not need to bridge it.'}</p>
        </section>

        <section className="bridge-visibility" aria-labelledby="bridge-visibility-title">
          <div className="bridge-ticket-head">
            <div className="bridge-mono bridge-accent">02 / TRACK</div>
            {hash && <button className="bridge-reset" onClick={clear} aria-label="Clear tracked transaction" title="Clear tracked transaction">
              <RotateCcw size={16} aria-hidden="true"/>
            </button>}
          </div>
          <h2 id="bridge-visibility-title">{reverse ? 'Track withdrawal and claim' : 'Verify both receipts'}</h2>
          <form onSubmit={event => { event.preventDefault(); check() }}>
            <div className="bridge-options">
              <label htmlFor="bridge-source-hash">{sourceName} transaction hash</label>
              <input id="bridge-source-hash" value={input} onChange={event => { setInput(event.target.value); setInputError(false) }}
                autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false}
                placeholder="0x…" aria-invalid={inputError} aria-describedby={inputError ? 'bridge-format-error' : undefined}/>
              {inputError && <span id="bridge-format-error" role="alert">Paste the full 0x transaction hash from {sourceName}.</span>}
            </div>
            <button type="submit" className="bridge-primary" disabled={hash !== null && result === null}>{hash ? 'Check again' : 'Check receipts'} <ArrowUpRight size={18} aria-hidden="true"/></button>
          </form>
          {hash && <>
            <p className={done ? 'bridge-done' : 'bridge-hint'} role="status">
              {done && <Check size={16} aria-hidden="true"/>}
              {status}
            </p>
            {canWait && <p className="bridge-hint">{automaticCheckQueued
              ? 'Automatic checks are still running. You can also check this hash again now.'
              : 'Automatic checks paused. Use Check again to look up the same hash. This won’t send another transaction.'}</p>}
            <dl className="bridge-record bridge-receipt">
              <div><dt>Source hash</dt><dd><code>{hash}</code></dd></div>
              {result && 'withdrawal' in result && <>
                <div><dt>Recipient</dt><dd>{result.withdrawal.recipient}</dd></div>
                <div><dt>Native amount</dt><dd>{formatEther(result.withdrawal.amount)} HYPE</dd></div>
                <div><dt>Outbox position</dt><dd>{result.withdrawal.position.toString()}</dd></div>
                <div><dt>Claim</dt><dd><a href={TESTNET_BRIDGE_URL} target="_blank" rel="noopener noreferrer">Open Kinetiq ↗</a></dd></div>
              </>}
              {result && 'deposit' in result && <>
                <div><dt>Recipient</dt><dd>{result.deposit.recipient}</dd></div>
                <div><dt>Native amount</dt><dd>{formatEther(result.deposit.amount)} HYPE</dd></div>
                {result.state === 'destination-pending'
                  ? <div><dt>Destination</dt><dd>Awaiting receipt</dd></div>
                  : <div><dt>Destination</dt><dd><a href={TARGET_EXPLORER + result.deposit.childHash} target="_blank" rel="noopener noreferrer">Elysium receipt ↗</a></dd></div>}
              </>}
            </dl>
          </>}
          <p className="bridge-hint">This tab remembers the public hash across refreshes. Clearing it removes it from this tab. Veylora does not sign or submit a bridge transaction on this page.</p>
        </section>
      </div>
      <footer className="bridge-footer"><span>VEYLORA MARKET</span><a href="/dashboard#vault">Open testnet vault <ArrowUpRight size={14} aria-hidden="true"/></a></footer>
    </main>
  </div>
}

function App() {
  const [direction, setDirection] = useState<Direction>(() => {
    try { return sessionStorage.getItem(SESSION_KEY + '.direction') === 'withdraw' ? 'withdraw' : 'deposit' } catch { return 'deposit' }
  })
  function choose(next: Direction) {
    setDirection(next)
    try { sessionStorage.setItem(SESSION_KEY + '.direction', next) } catch { /* In-memory direction is enough. */ }
  }
  return <BridgeTracker key={direction} direction={direction} choose={choose}/>
}

createRoot(document.getElementById('root')!).render(<App/>)
