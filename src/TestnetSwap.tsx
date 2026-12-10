import { useRef, useState } from 'react'
import { quoteTestnetSwap, reconcileTestnetSwap, submitTestnetSwap, swapOutput, testSwapCanSubmit, type SwapSide, type TestSwapQuote } from './lib/elysium-test-swap'
import { connectBridgeWallet } from './lib/elysium-bridge-wallet'
import type { MarketWallet } from './lib/elysium-market-auth'

export default function TestnetSwap({wallet}: {wallet?: MarketWallet}) {
  const [from, setFrom] = useState<SwapSide>('HYPE')
  const [amount, setAmount] = useState('')
  const [quote, setQuote] = useState<TestSwapQuote | null>(null)
  const [recoveryHash, setRecoveryHash] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const to = from === 'HYPE' ? 'USDC' : 'HYPE'
  async function run(action: 'quote' | 'swap' | 'recover') {
    if (lock.current) return
    lock.current = true
    setBusy(true); setMessage('')
    try {
      if (action === 'quote') { setQuote(null); setQuote(await quoteTestnetSwap(from, amount)); return }
      if (action === 'recover') {
        if (!wallet) throw new Error('Open the original EVM wallet to check its previous swap.')
        await connectBridgeWallet(wallet.provider, 99801)
        setMessage(await reconcileTestnetSwap(wallet.provider, recoveryHash)); return
      }
      if (!wallet || !quote) throw new Error('Connect an EVM wallet and get a fresh quote.')
      const account = await connectBridgeWallet(wallet.provider, 99801)
      const result = await submitTestnetSwap(quote, wallet.provider, account)
      setQuote(null)
      setMessage(result.confirmed ? 'Testnet swap confirmed. See your wallet for the receipt.' : 'Submitted. Check the same hash in your wallet before retrying: ' + result.hash)
    } catch (error) { setMessage(error instanceof Error ? error.message.split('\n')[0].slice(0,240) : 'The swap could not be verified.') }
    finally { setBusy(false); lock.current = false }
  }
  return <section className="bridge-panel" aria-label="Public testnet swap">
    <h2>Swap test HYPE and USDC</h2>
    <p className="bridge-hint">Public wallet swap on Elysium Testnet. It does not spend from or deposit into a private Vault. Test tokens have no cash value.</p>
    <form className="bridge-options" onSubmit={event=>{event.preventDefault();void run('quote')}}>
      <label htmlFor="test-swap-from">Pay with</label>
      <select id="test-swap-from" value={from} disabled={busy} onChange={event=>{setFrom(event.target.value as SwapSide);setQuote(null);setMessage('')}}>
        <option value="HYPE">Test HYPE</option><option value="USDC">Test USDC</option>
      </select>
      <label htmlFor="test-swap-amount">Amount</label>
      <input id="test-swap-amount" inputMode="decimal" value={amount} disabled={busy} required onChange={event=>{setAmount(event.target.value);setQuote(null);setMessage('')}}/>
      <button type="submit" className="bridge-primary" disabled={busy}>Get testnet quote</button>
    </form>
    {quote && <div aria-live="polite"><p>Estimated receive: {swapOutput(quote)} test {to}</p><p>Minimum receive: {swapOutput(quote, true)} test {to}</p>
      {testSwapCanSubmit ? <button type="button" className="bridge-back" disabled={busy || !wallet} onClick={()=>void run('swap')}>Review in wallet</button> : <p>Quote-only preview. Swap signing is off.</p>}
    </div>}
    {testSwapCanSubmit && <details><summary>Check previous swap</summary>
      <label htmlFor="test-swap-previous-hash">Public swap hash (only if the wallet did not return it)</label>
      <input id="test-swap-previous-hash" value={recoveryHash} disabled={busy} onChange={event=>setRecoveryHash(event.target.value)}/>
      <button type="button" className="bridge-back" disabled={busy || !wallet} onClick={()=>void run('recover')}>Check previous swap</button>
    </details>}
    {message && <p role="status" className="bridge-hint">{message}</p>}
  </section>
}
