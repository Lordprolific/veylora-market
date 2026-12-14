import { ArrowDown, ArrowUpRight } from 'lucide-react'
import { useRef, useState } from 'react'
import { expiredSwapMessage, PreviousSwapNeedsReview, quoteTestnetSwap, reconcileTestnetSwap, submitTestnetSwap, swapOutput, swapErrorMessage, testSwapCanSubmit, type SwapSide, type TestSwapQuote } from './lib/elysium-test-swap'
import { connectBridgeWallet } from './lib/elysium-bridge-wallet'
import type { MarketWallet } from './lib/elysium-market-auth'

export default function TestnetSwap({wallet, wallets, onWalletChange, onConnected}: {wallet?: MarketWallet; wallets: MarketWallet[]; onWalletChange: (id: string) => void; onConnected: () => void}) {
  const [from, setFrom] = useState<SwapSide>('HYPE')
  const [amount, setAmount] = useState('')
  const [quote, setQuote] = useState<TestSwapQuote | null>(null)
  const [recoveryHash, setRecoveryHash] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const recovery = useRef<HTMLDetailsElement>(null)
  const to = from === 'HYPE' ? 'USDC' : 'HYPE'
  async function run(action: 'quote' | 'swap' | 'recover' | 'expire') {
    if (lock.current) return
    lock.current = true
    setBusy(true); setMessage('')
    try {
      if (action === 'quote') { setQuote(null); setQuote(await quoteTestnetSwap(from, amount)); return }
      if (action === 'recover' || action === 'expire') {
        if (!wallet) throw new Error('Open the original EVM wallet to check its previous swap.')
        await connectBridgeWallet(wallet.provider, 99901)
        onConnected()
        if (action === 'expire') setQuote(null)
        setMessage(await reconcileTestnetSwap(wallet.provider, recoveryHash, action === 'expire')); return
      }
      if (!wallet || !quote) throw new Error('Connect an EVM wallet and get a fresh quote.')
      const account = await connectBridgeWallet(wallet.provider, 99901)
      onConnected()
      const result = await submitTestnetSwap(quote, wallet.provider, account)
      setQuote(null)
      if (result.expiredAttemptCleared) { setRecoveryHash(''); setMessage(expiredSwapMessage); return }
      setMessage(result.confirmed ? 'Mainnet swap confirmed. See your wallet for the receipt.' : 'Submitted. Check the same hash in your wallet before retrying: ' + result.hash)
    } catch (error) {
      if (error instanceof PreviousSwapNeedsReview) {
        if (recovery.current) recovery.current.open = true
        if (error.swapHash) setRecoveryHash(error.swapHash)
      }
      setMessage(error instanceof Error ? swapErrorMessage(error, from) : 'The swap could not be verified.')
    }
    finally { setBusy(false); lock.current = false }
  }
  function selectSide(next: SwapSide) {
    if (next === from) return
    setFrom(next); setAmount(''); setQuote(null); setMessage('')
  }
  return <section className="bridge-swap" aria-labelledby="swap-heading">
    <div className="bridge-lead">
      <div className="bridge-mono bridge-accent">ELYSIUM MAINNET</div>
      <h1 id="swap-heading">Swap</h1>
      <p>Swap HYPE and USDC in your connected wallet.</p>
    </div>
    <div className="bridge-swap-flow">
      <div className="bridge-segments" role="group" aria-label="Swap direction">
        <button type="button" aria-pressed={from === 'HYPE'} disabled={busy} onClick={() => selectSide('HYPE')}>HYPE to USDC</button>
        <button type="button" aria-pressed={from === 'USDC'} disabled={busy} onClick={() => selectSide('USDC')}>USDC to HYPE</button>
      </div>
      <form onSubmit={event=>{event.preventDefault();void run('quote')}}>
        {wallets.length > 1 && <div className="bridge-options">
          <label htmlFor="test-swap-wallet">Wallet</label>
          <select id="test-swap-wallet" value={wallet?.id ?? ''} disabled={busy} onChange={event=>{onWalletChange(event.target.value);setQuote(null);setMessage('')}}>
            {wallets.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </div>}
        <div className="bridge-options">
          <label htmlFor="test-swap-amount">Amount in {from}</label>
          <input id="test-swap-amount" inputMode="decimal" placeholder="0.0" maxLength={24} value={amount} disabled={busy} required onChange={event=>{setAmount(event.target.value);setQuote(null);setMessage('')}}/>
        </div>
        <dl className="bridge-details" aria-live="polite">
          <div><dt><ArrowDown size={14} aria-hidden="true"/> Mainnet pool quote</dt><dd>{quote ? swapOutput(quote) : '—'} {to}</dd></div>
          {quote && <div><dt>Minimum receive</dt><dd>{swapOutput(quote, true)} {to}</dd></div>}
        </dl>
        {quote && <p className="bridge-hint">Public swap · 1% slippage limit. USDC may require separate token and Permit2 approvals.</p>}
        <button type="submit" className={quote && testSwapCanSubmit ? 'bridge-back bridge-swap-refresh' : 'bridge-primary'} disabled={busy}>{busy ? 'Working…' : 'Get quote'}</button>
      </form>
      {quote && (testSwapCanSubmit
        ? <button type="button" className="bridge-primary" disabled={busy || !wallet} onClick={()=>void run('swap')}>Review in wallet <ArrowUpRight size={18} aria-hidden="true"/></button>
        : <p className="bridge-hint">Quote-only preview. Swap signing is off.</p>)}
      {quote && testSwapCanSubmit && !wallet && <p className="bridge-hint">Open this page in an EVM wallet to continue.</p>}
      {message && <p role="status" className="bridge-hint">{message}</p>}
      {testSwapCanSubmit && <details ref={recovery} className="bridge-swap-recovery"><summary>Check previous swap</summary>
        <div className="bridge-options">
          <label htmlFor="test-swap-previous-hash">Public swap hash</label>
          <input id="test-swap-previous-hash" placeholder="0x…" value={recoveryHash} disabled={busy} onChange={event=>setRecoveryHash(event.target.value)}/>
        </div>
        <button type="button" className="bridge-back" disabled={busy || !wallet} onClick={()=>void run('recover')}>Check status</button>
        {!recoveryHash.trim() && <>
          <p className="bridge-hint">No transaction in your wallet history? You can clear a hashless attempt after its quote expires on-chain.</p>
          <button type="button" className="bridge-back" disabled={busy || !wallet} onClick={()=>void run('expire')}>Clear expired attempt</button>
        </>}
      </details>}
    </div>
  </section>
}
