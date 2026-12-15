import { maxRequestSize, parseRequest, recipientCode, type RecipientRequest } from './lib/recipient-request'
import { networkMessage } from './lib/public-rpc'
import { useWalletConnection } from './lib/use-wallet-connection'
import LaunchCountdown from './LaunchCountdown'
import '@fontsource-variable/inter-tight/wght.css'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDown, ArrowLeftRight, ArrowUpRight, Check, Repeat2, CircleHelp, RotateCcw } from 'lucide-react'
import { formatEther } from 'viem'
import { vaultFundingLimit } from './lib/bridge-vault'
import { readHypeVaultConfig } from './lib/hype-vault-config'
import { parseVaultPaymentAmount } from './lib/vault-payment-assets'
import type { Address, Hash, EIP1193Provider } from 'viem'
import { rememberMarketWallet, preferredMarketWallet, watchMarketWallets, type MarketWallet } from './lib/elysium-market-auth'
import { BRIDGE_AMOUNT_INPUT_LENGTH, connectBridgeWallet, prepareNativeBridge, prepareNativeClaim, submitBridgePlan, type BridgePlan } from './lib/elysium-bridge-wallet'
import {
  TARGET_EXPLORER, pollNativeBridge, trackNativeWithdrawal, validSourceHash,
} from './lib/elysium-bridge-tracker'
import type { BridgeResult } from './lib/elysium-bridge-tracker'
import './bridge-theme'
import './site-unity.css'
import './neon-atmosphere.css'
import './private-bridge.css'
import './mobile-forms.css'
import TestnetSwap from './TestnetSwap'
import { testSwapQuoteEnabled } from './lib/elysium-test-swap'

const SESSION_KEY = 'vey.elysium-mainnet.bridge.source.v1'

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
  'source-pending': 'No source receipt yet. If this persists, check that your hash is from HyperEVM Mainnet (999).',
  'source-failed': 'The HyperEVM Mainnet transaction reverted. No bridge deposit was credited from it.',
  unsupported: 'The source receipt does not contain a single supported native HYPE deposit. Token swaps, retryable routes, and batches are not verified here.',
  unavailable: 'The chain data could not be verified. Check the explorer or try again; don’t send again just because this check is unavailable.',
  'destination-pending': 'Source deposit verified. Waiting for the corresponding Elysium Mainnet receipt.',
  'destination-failed': 'The corresponding Elysium Mainnet transaction reverted. No wallet credit was verified.',
  'withdrawal-pending': 'Withdrawal confirmed on Elysium. It has not been claimed on HyperEVM. Use Review claim to check whether it is ready.',
  'withdrawal-claimed': 'The canonical HyperEVM Mainnet outbox confirms this withdrawal was claimed.',
  'wallet-confirmed': 'Elysium Mainnet wallet delivery confirmed. This has not funded a private vault balance.',
}

function BridgeTracker({ direction, choose, swapOpen, funding }: { funding: boolean; direction: Direction; choose: (value: Direction) => void; swapOpen: boolean }) {
  const reverse = direction === 'withdraw'
  const sourceName = reverse ? 'Elysium Mainnet' : 'HyperEVM Mainnet'
  const key = reverse ? SESSION_KEY + '.withdraw' : SESSION_KEY
  const [hash, setHash] = useState(() => savedHash(key))
  const [input, setInput] = useState(() => savedHash(key) ?? '')
  const [result, setResult] = useState<BridgeResult | null>(null)
  const [automaticCheckQueued, setAutomaticCheckQueued] = useState(false)
  const [revision, refresh] = useState(0)
  const [inputError, setInputError] = useState(false)
  const [wallets, setWallets] = useState<MarketWallet[]>([])
  const [walletId, setWalletId] = useState('')
  const wallet = wallets.find(w => w.id === walletId) ?? preferredMarketWallet(wallets)
  const {connection,refresh:refreshConnection} = useWalletConnection(wallet?.provider)
  const [disconnected,setDisconnected] = useState(() => {
    try { return localStorage.getItem('veylora:wallet-disconnected') === '1' } catch { return false }
  })
  useEffect(() => {
    const update = (event: StorageEvent) => {
      if (event.key === 'veylora:wallet-disconnected') setDisconnected(event.newValue === '1')
    }
    window.addEventListener('storage',update)
    return () => window.removeEventListener('storage',update)
  },[])
  function rememberConnection() {
    if (wallet) rememberMarketWallet(wallet)
    setDisconnected(false)
    refreshConnection()
  }
  function pickWallet(id: string) {
    setWalletId(id)

    setPlan(null)
  }
  const [amount, setAmount] = useState('')
  const [plan, setPlan] = useState<BridgePlan | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [problem, setProblem] = useState('')
  const [shieldAmount, setShieldAmount] = useState('')
  const [shieldMessage, setShieldMessage] = useState('')
  const [funded, setFunded] = useState<Hash | null>(null)
  const [accepted, setAccepted] = useState(false)
  const [claimHash, setClaimHash] = useState(() => savedHash(key+'.claim'))
  const busyRef = useRef(false)
  const walletReviewRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (plan) walletReviewRef.current?.focus() }, [plan])
  const intentKey = 'vey.mainnet.bridge.wallet-review'
  useEffect(() => watchMarketWallets(setWallets), [])
  useEffect(() => {
    const invalidate = () => { setPlan(null) }
    wallet?.provider.on?.('accountsChanged', invalidate)
    wallet?.provider.on?.('chainChanged', invalidate)
    return () => {
      wallet?.provider.removeListener?.('accountsChanged', invalidate)
      wallet?.provider.removeListener?.('chainChanged', invalidate)
    }
  }, [wallet?.provider])
  const [toRecipient,setToRecipient] = useState(false)
  const [incoming,setIncoming] = useState('')
  const [code,setCode] = useState('')
  const [requestValue,setRequestValue] = useState('')
  const [requestError,setRequestError] = useState('')
  const [created,setCreated] = useState<RecipientRequest | null>(null)
  const [download,setDownload] = useState('')
  useEffect(() => {
    if (!created) return
    const url = URL.createObjectURL(new Blob([JSON.stringify(created)],{type:'application/json'}))
    setDownload(url)
    return () => URL.revokeObjectURL(url)
  },[created])
  async function loadVault(account:Address,provider:EIP1193Provider) {
      if (!('Buffer' in globalThis)) {
        const { Buffer } = await import('buffer')
        Object.defineProperty(globalThis, 'Buffer', { value: Buffer, configurable: true })
      }
      const { createHypeVault } = await import('./lib/hype-vault')
      return createHypeVault(readHypeVaultConfig(), account, provider as EIP1193Provider)
  }
  async function makeRequest() {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setRequestError('Preparing a one-use proof. Keep this page open.')
    try {
      if (!wallet) throw Error('Connect your Elysium wallet in a wallet browser.')
      const account = await connectBridgeWallet(wallet.provider,99901)
      rememberConnection()
      const vault = await loadVault(account,wallet.provider as EIP1193Provider)
      const request = await vault.requestDeposit(requestValue)
      setCreated(request)
      setRequestError('')
    } catch (e) { setRequestError(walletError(e)) }
    finally { setBusy(false); busyRef.current = false }
  }
  function resetTarget(other:boolean) {
    setToRecipient(other)
    setIncoming('')
    setCode('')
    setShieldAmount('')
    setAccepted(false)
    setShieldMessage('')
  }
  async function readFile(file?:File) {
    if (busyRef.current) return
    resetTarget(true)
    if (!file) return
    busyRef.current = true
    setBusy(true)
    try {
      if (file.size > maxRequestSize) throw Error()
      const request = parseRequest(await file.text(),readHypeVaultConfig().pool)
      setIncoming(JSON.stringify(request))
      setShieldAmount(request.amount)
    } catch { setShieldMessage('Invalid or expired request. Ask the recipient for a fresh file.') }
    finally { setBusy(false); busyRef.current = false }
  }
  async function fundVault() {
    if (!hash || !funding || reverse || !accepted || result?.state !== 'wallet-confirmed' || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      if (!wallet) throw Error('Open this page in the wallet you used for the bridge.')
      const requested = parseVaultPaymentAmount(shieldAmount.trim(), 'HYPE')
      if (requested.units > vaultFundingLimit(result.deposit.amount)) throw Error('Choose an amount within the displayed limit.')
      setShieldMessage('Checking your Elysium account…')
      const account = await connectBridgeWallet(wallet.provider, 99901)
      if (account.toLowerCase() !== result.deposit.recipient.toLowerCase()) throw Error('Select the account shown on the bridge receipt.')
      rememberConnection()
      setShieldMessage('Checking receipts and preparing your Vault deposit. Keep this page open.')
      const vault = await loadVault(account, wallet.provider as EIP1193Provider)
      if (toRecipient && !incoming) throw Error('Choose a recipient request first.')
      const destination = toRecipient ? {raw:incoming, code} : undefined
      await vault.run({ type: 'deposit', amount: requested.canonical, bridgeSource: hash, destination })
      setFunded(hash)
      setShieldMessage(requested.canonical + (toRecipient ? ' HYPE confirmed for the requested Vault.' : ' HYPE confirmed in your Vault.'))
    } catch (error) {
      setShieldMessage(walletError(error) + ' Check your Vault and wallet activity before retrying.')
    } finally {
      setAccepted(false)
      setBusy(false)
      busyRef.current = false
    }
  }
  function track(next: Hash) {
    resetTarget(false)
    setAccepted(false)
    setShieldMessage('')
    setShieldAmount('')
    setFunded(null)
    setPlan(null)
    try { sessionStorage.setItem(key, next) } catch { /* The current view can still track this transfer. */ }
    setResult(null)
    setAutomaticCheckQueued(false)
    setHash(next)
    setInput(next)
    refresh(n => n + 1)
  }
  function walletError(e: unknown) {
    const err = e as { code?: number } | null
    const message = networkMessage(e)
    if (message) return message
    return err?.code === 4001 ? 'Wallet approval was cancelled.' : e instanceof Error ? e.message.split('\n')[0].slice(0, 180)
      : 'Could not verify the wallet request. Check wallet activity before trying again.'
  }
  async function review(kind: Direction | 'claim') {
    if (busyRef.current) return
    if (funding && hash) { setProblem('Check your existing transfer first.'); return }
    if (!wallet) { setProblem('Open this page in an EVM wallet browser or enable a wallet extension.'); return }
    busyRef.current = true
    setBusy(true); setPlan(null); setProblem(''); setMessage('')
    try {
      const chain = kind === 'withdraw' ? 99901 : 999
      const account: Address = await connectBridgeWallet(wallet.provider, chain)
      rememberConnection()
      if (kind === 'claim') {
        if (!hash) throw new Error('Track an Elysium withdrawal before reviewing its claim.')
        setPlan(await prepareNativeClaim(hash, account))
      } else {
        setClaimHash(null)
        try { sessionStorage.removeItem(key+'.claim') } catch { /* Nonessential recovery hint. */ }
        setPlan(await prepareNativeBridge(kind, account, amount))
      }
    } catch (e) { setProblem(walletError(e)) }
    finally { busyRef.current = false; setBusy(false) }
  }
  async function approve() {
    if (!wallet || !plan || busyRef.current) return
    const review = plan
    busyRef.current = true; setBusy(true); setProblem(''); setMessage('')
    try {
      if (!navigator.locks) throw new Error('Use a current wallet browser that supports safe transaction coordination.')
      await navigator.locks.request(intentKey, async () => {
        if (localStorage.getItem(intentKey)) throw new Error('A wallet request needs checking. Review wallet activity before another submission.')
        let next: Hash
        try {
          next = await submitBridgePlan(wallet.provider, review, undefined, () => {
            localStorage.setItem(intentKey, JSON.stringify({ chain: review.chain, account: review.from, kind: review.kind }))
          })
        }
        catch (e) {
          if ((e as { code?: number } | null)?.code === 4001) localStorage.removeItem(intentKey)
          throw e
        }
        if (review.kind === 'claim') {
          try { sessionStorage.setItem(key+'.claim', next) } catch { /* Visible hash is still available. */ }
          setClaimHash(next)
          setMessage('Claim submitted. Use Check again to verify delivery on HyperEVM.')
          setResult(null); refresh(n => n + 1)
        } else {
          track(next)
          setMessage('Submitted from your wallet. Watch the verified receipts below.')
        }
        localStorage.removeItem(intentKey)
        setPlan(null)
      })
    } catch (e) { setProblem(walletError(e)); setPlan(null) }
    finally { busyRef.current = false; setBusy(false) }
  }
  function acknowledgeWalletActivity() {
    try { localStorage.removeItem(intentKey); setProblem(''); setMessage('If the wallet shows a submitted transaction, use its hash to track it below.') }
    catch { setProblem('This browser blocks storage required for wallet approvals.') }
  }

  useEffect(() => {
    if (!hash) return
    return pollNativeBridge(hash, (next, queued) => {
      setResult(next)
      setAutomaticCheckQueued(queued)
    }, reverse ? { lookup: trackNativeWithdrawal } : undefined)
  }, [hash, revision, reverse])

  function check() {
    if (busyRef.current) return
    const source = input.trim()
    if (!validSourceHash(source)) {
      setInputError(true)
      return
    }
    setInputError(false)
    track(source)
  }

  function clear() {
    setPlan(null)
    try { sessionStorage.removeItem(key) } catch { /* Storage may be unavailable. */ }
    setHash(null)
    setClaimHash(null)
    try { sessionStorage.removeItem(key+'.claim') } catch { /* Storage may be unavailable. */ }
    setInput('')
    setInputError(false)
    setResult(null)
    setAutomaticCheckQueued(false)
  }

  const canWait = result?.state === 'source-pending' || result?.state === 'destination-pending' || result?.state === 'unavailable'

  const done = result?.state === 'wallet-confirmed' || result?.state === 'withdrawal-claimed'
  const status = reverse && result
    ? result.state === 'source-pending' ? 'No withdrawal receipt yet on Elysium Mainnet (99901).'
    : result.state === 'source-failed' ? 'The Elysium Mainnet transaction reverted. No withdrawal was initiated.'
    : result.state === 'unsupported' ? 'This receipt does not contain one supported native HYPE withdrawal.'
    : stateCopy[result.state]
    : result ? stateCopy[result.state] : 'Checking ' + sourceName + '…'

  return <div className="bridge-shell vey-home">
    <header className="bridge-header">
      <a className="bridge-brand" href="/"><img src="/veylora-mark.svg" alt="" width="25" height="25"/> Veylora Market</a>
      <span className="bridge-chip">ELYSIUM MAINNET · REAL FUNDS</span>
      <LaunchCountdown compact />
    </header>
    <main className="bridge-main">
      <div className={testSwapQuoteEnabled ? 'bridge-workspace' : undefined}>
      {testSwapQuoteEnabled && <nav className="bridge-sidebar" aria-label="Bridge tools">
        <a href="#bridge" aria-current={!swapOpen ? 'page' : undefined}><ArrowLeftRight size={17} aria-hidden="true"/> Bridge</a>
        <a href="#swap" aria-current={swapOpen ? 'page' : undefined}><Repeat2 size={17} aria-hidden="true"/> Swap</a>
      </nav>}
      <div className="bridge-content">
      {connection && !disconnected && <div className="bridge-hint bridge-account" role="status">{wallet?.name} · {connection.address.slice(0,6)}…{connection.address.slice(-4)}</div>}
      <div hidden={swapOpen}>
      <div className="bridge-lead">
        {funding ? <>
          <div className="bridge-mono bridge-accent">HYPEREVM / ELYSIUM</div>
          <h1>Bridge to Vault</h1>
          <p>Bridge HYPE to your Elysium wallet, then fund your Vault or a private recipient request.</p>
          <div className="bridge-footnote">Two approvals. Both the bridge and deposit show your address and amount publicly. The recipient’s wallet address stays out of the deposit. Leave HYPE for gas on both networks.</div>
          <details className="request-panel">
            <summary>Receive HYPE privately</summary>
            <p>Use your Vault wallet in this browser. Keep its site data. Losing it can permanently lose access to the HYPE. Share only with one trusted sender.</p>
            {!created ? <form onSubmit={e=>{e.preventDefault();void makeRequest()}}>
              <label className="bridge-options">Request amount in HYPE
                <input required disabled={busy} value={requestValue} inputMode="decimal" maxLength={27} placeholder="0.01" onChange={e=>setRequestValue(e.target.value)}/>
              </label>
              <button className="bridge-primary" disabled={busy}>Create recipient request</button>
            </form> : <>
              <strong>{created.amount} HYPE · one use</strong>
              <p>Send the file to the payer. Confirm this code through a separate trusted channel. Never share your wallet keys.</p>
              <code>{recipientCode(created)}</code>
              {download && <a className="bridge-networks" href={download} download="VeyLora-request.json">Save request file <ArrowDown size={19}/></a>}
              <p>Open within 24 hours. Expiry is enforced by this app only. Keep your site data even after expiry. Refresh your <a href="/vault">Vault</a> after the sender confirms.</p>
              <button className="bridge-back" onClick={()=>{setCreated(null);setDownload('');setRequestValue('')}}>New request</button>
            </>}
            <div role="status">{requestError}</div>
          </details>
          <a className="bridge-proof-demo" href="#bridge">Public Bridge <ArrowUpRight size={16}/></a>
        </> : <>
        <div className="bridge-mono bridge-accent">01 / CROSS-CHAIN FUNDING</div>
        <h1>Public Bridge</h1>
        <p>Receive HYPE or USDCe on Elysium from other networks, or use the native HYPE bridge below.</p>
        <a className="bridge-networks" href="/multichain/"><span>Bridge from other networks<small>Solana, BNB Chain, Ethereum, Base and more</small></span><ArrowUpRight size={22} aria-hidden="true"/></a>
        <div className="bridge-footnote"><CircleHelp size={17} aria-hidden="true"/> Bridge transfers are public. Depositing in the private vault is a separate step.</div>
        <a className="bridge-networks vault-route" href="#vault"><span>Bridge to Vault<small>HyperEVM → Elysium wallet → Private Vault</small></span><ArrowUpRight size={22}/></a>
        <a className="bridge-proof-demo" href="/bridge-proof" target="_blank" rel="noopener noreferrer">How private proofs work · Offline demo <ArrowUpRight size={16} aria-hidden="true"/></a>
        </>}
      </div>
      <div className="bridge-grid">
        <section className="bridge-ticket" aria-labelledby="bridge-ticket-title">
          <div className="bridge-mono bridge-accent">01 / NATIVE BRIDGE</div>
          <h2 id="bridge-ticket-title">Send HYPE</h2>
          {!funding && <div className="bridge-segments" role="group" aria-label="Transfer direction">
            <button type="button" aria-pressed={!reverse} disabled={busy} onClick={() => choose('deposit')}>To Elysium</button>
            <button type="button" aria-pressed={reverse} disabled={busy} onClick={() => choose('withdraw')}>To HyperEVM</button>
          </div>}
          <dl className="bridge-details">
            <div><dt>From</dt><dd><strong>{sourceName}</strong><small>Chain {reverse ? 99901 : 999} · native HYPE</small></dd></div>
            <div className="bridge-step-arrow" aria-hidden="true"><ArrowDown size={15}/></div>
            <div><dt>To</dt><dd><strong>{reverse ? 'HyperEVM Mainnet' : 'Elysium Mainnet'}</strong><small>Chain {reverse ? 999 : 99901} · public wallet</small></dd></div>
          </dl>
          <form className="bridge-wallet-form" onSubmit={event => { event.preventDefault(); void review(direction) }}>
            {wallets.length > 1 && <div className="bridge-options"><label htmlFor="bridge-wallet">Wallet</label>
              <select id="bridge-wallet" disabled={busy} value={wallet?.id ?? ''} onChange={e => { pickWallet(e.target.value) }}>
                {wallets.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select></div>}
            <div className="bridge-options"><label htmlFor="bridge-amount">Amount in HYPE</label>
              <input id="bridge-amount" inputMode="decimal" maxLength={BRIDGE_AMOUNT_INPUT_LENGTH} placeholder="0.01" value={amount}
                onChange={event => { setAmount(event.target.value); setPlan(null) }} disabled={busy} required />
            </div>
            {funding && <p className="bridge-hint">{hash ? 'Tracking a transfer. Use the reset button in Track before starting another.' : 'Already bridged? Enter your receipt in Track. Shield up to 0.1 HYPE once per receipt here, subject to capacity. Any remainder stays in your public wallet.'}</p>}
            <button type="submit" className="bridge-primary" disabled={busy || (funding && !!hash)}>{reverse ? 'Review withdrawal' : 'Review deposit'} <ArrowUpRight size={18} aria-hidden="true"/></button>
          </form>
          {plan && <div className="bridge-approval" ref={walletReviewRef} tabIndex={-1} aria-label="Wallet approval summary">
            <p><b>{plan.kind === 'claim' ? 'Claim' : plan.kind === 'withdraw' ? 'Withdraw' : 'Deposit'} {formatEther(plan.amount)} HYPE</b></p>
            <p>Wallet: <code>{plan.recipient}</code></p>
            <p>Approve on {plan.chain === 999 ? 'HyperEVM Mainnet (999)' : 'Elysium Mainnet (99901)'}. Estimated gas allowance: {formatEther(plan.maximumFee)} HYPE.</p>
            <button type="button" className="bridge-primary" onClick={() => void approve()} disabled={busy}>Approve in wallet</button>
            <button type="button" className="bridge-back" onClick={() => setPlan(null)} disabled={busy}>Cancel review</button>
          </div>}
          {message && <p className="bridge-hint" role="status">{message}</p>}
          {problem && <p className="bridge-problem" role="alert">{problem}</p>}
          {problem && /wallet request needs checking/i.test(problem) &&
            <button type="button" className="bridge-back" disabled={busy} onClick={acknowledgeWalletActivity}>I checked my wallet activity</button>}
          {reverse && <p className="bridge-hint">Withdrawals require a separate claim after rollup confirmation. The claim uses gas on HyperEVM Mainnet.</p>}
        </section>

        <section className="bridge-visibility" aria-labelledby="bridge-visibility-title">
          <div className="bridge-ticket-head">
            <div className="bridge-mono bridge-accent">02 / TRACK</div>
            {hash && <button className="bridge-reset" onClick={clear} disabled={busy} aria-label="Clear tracked transaction" title="Clear tracked transaction">
              <RotateCcw size={16} aria-hidden="true"/>
            </button>}
          </div>
          <h2 id="bridge-visibility-title">{reverse ? 'Track withdrawal and claim' : 'Verify both receipts'}</h2>
          <form onSubmit={event => { event.preventDefault(); check() }}>
            <div className="bridge-options">
              <label htmlFor="bridge-source-hash">{sourceName} transaction hash</label>
              <input id="bridge-source-hash" disabled={busy} value={input} onChange={event => { setInput(event.target.value); setInputError(false); setPlan(null) }}
                autoCapitalize="off" autoCorrect="off" autoComplete="off" spellCheck={false}
                placeholder="0x…" aria-invalid={inputError} aria-describedby={inputError ? 'bridge-format-error' : undefined}/>
              {inputError && <span id="bridge-format-error" role="alert">Paste the full 0x transaction hash from {sourceName}.</span>}
            </div>
            <button type="submit" className="bridge-primary" disabled={busy || (hash !== null && result === null)}>{hash ? 'Check again' : 'Check receipts'} <ArrowUpRight size={18} aria-hidden="true"/></button>
          </form>
          {hash && <>
            <p className={done ? 'bridge-done' : 'bridge-hint'} role="status">
              {done && <Check size={16} aria-hidden="true"/>}
              {status}
            </p>
            {funding && hash && result?.state === 'wallet-confirmed' && <div className="vault-funding">
              <div className="bridge-mono">03 / PRIVATE VAULT</div>
              <h2>Shield HYPE</h2>
              {funded !== hash && <form onSubmit={e => { e.preventDefault(); void fundVault() }}>
                <p className="bridge-hint">Delivered to <code>{result.deposit.recipient}</code>. Use this same account and keep this browser’s site data.</p>
                <div className="bridge-segments" role="group" aria-label="Vault destination">
                  <button type="button" disabled={busy} aria-pressed={!toRecipient} onClick={()=>resetTarget(false)}>My Vault</button>
                  <button type="button" disabled={busy} aria-pressed={toRecipient} onClick={()=>resetTarget(true)}>Recipient Vault</button>
                </div>
                {toRecipient && <>
                  <label className="bridge-options">Recipient request file
                    <input type="file" accept=".json,application/json" required disabled={busy} onChange={e=>void readFile(e.target.files?.[0])}/>
                  </label>
                  <label className="bridge-options">Code from recipient via a separate trusted channel
                    <input required autoComplete="off" spellCheck={false} disabled={busy} value={code} maxLength={24} minLength={24} onChange={e=>{setCode(e.target.value);setAccepted(false)}}/>
                  </label>
                  <p className="bridge-hint">Only fund a request you verified with the recipient. You cannot recover their funds. Your payment amount and address remain public.</p>
                </>}
                <label className="bridge-options">Amount in HYPE · up to {formatEther(vaultFundingLimit(result.deposit.amount))}
                  <input required disabled={busy} readOnly={toRecipient} inputMode="decimal" maxLength={27} value={shieldAmount} placeholder="0.00" onChange={e=>{setShieldAmount(e.target.value);setAccepted(false);setShieldMessage('')}}/>
                </label>
                <label className="funding-check"><input type="checkbox" required disabled={busy} checked={accepted} onChange={e=>setAccepted(e.target.checked)}/>I understand my address and deposit amount are public. I have reserved HYPE for gas.</label>
                <button className="bridge-primary" type="submit" disabled={busy || !accepted || !shieldAmount || (toRecipient && (!incoming || code.length !== 24))}>{toRecipient ? "Review recipient deposit" : "Review Vault deposit"}</button>
              </form>}
              <p role="status">{shieldMessage}</p>
              <a className="bridge-proof-demo" href="/vault#vault-pay">{funded === hash && !toRecipient ? 'Pay privately from Vault' : 'Open your Vault'} ↗</a>
            </div>}
            {!funding && result?.state === 'wallet-confirmed' && <a className="bridge-proof-demo" href="/vault#vault-deposit">Review separate HYPE Vault deposit <ArrowUpRight size={16} aria-hidden="true"/></a>}
            {canWait && <p className="bridge-hint">{automaticCheckQueued
              ? 'Automatic checks are still running. You can also check this hash again now.'
              : 'Automatic checks paused. Use Check again to look up the same hash. This won’t send another transaction.'}</p>}
            <dl className="bridge-record bridge-receipt">
              <div><dt>Source hash</dt><dd><code>{hash}</code></dd></div>
              {result && 'withdrawal' in result && <>
                <div><dt>Recipient</dt><dd>{result.withdrawal.recipient}</dd></div>
                <div><dt>Native amount</dt><dd>{formatEther(result.withdrawal.amount)} HYPE</dd></div>
                <div><dt>Outbox position</dt><dd>{result.withdrawal.position.toString()}</dd></div>
                {result.state === 'withdrawal-pending' && <div><dt>HyperEVM claim</dt><dd><button type="button" className="bridge-back" disabled={busy || !!claimHash} onClick={() => void review('claim')}>{busy && !plan ? 'Checking wallet…' : 'Review claim'}</button></dd></div>}
                {claimHash && <div><dt>Submitted claim hash</dt><dd><code>{claimHash}</code></dd></div>}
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
          <p className="bridge-hint">This tab remembers the public hash across refreshes. Clearing it removes it from this tab. Only your wallet can approve and sign a bridge transaction. VeyLora never handles your private key.</p>
        </section>
      </div>
      </div>
      {testSwapQuoteEnabled && <div hidden={!swapOpen}><TestnetSwap wallet={wallet} wallets={wallets} onWalletChange={pickWallet} onConnected={rememberConnection}/></div>}
      </div>
      </div>
      <footer className="bridge-footer"><span>VEYLORA MARKET</span><a href="/vault">Open mainnet vault <ArrowUpRight size={14} aria-hidden="true"/></a></footer>
    </main>
  </div>
}

function App() {
  const isSwap = () => testSwapQuoteEnabled && window.location.hash === '#swap'
  const [funding, setFunding] = useState(window.location.hash === '#vault')
  const [swapOpen, setSwapOpen] = useState(isSwap)
  useEffect(() => {
    const sync = () => { setSwapOpen(isSwap()); setFunding(window.location.hash === '#vault') }
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  const [direction, setDirection] = useState<Direction>(() => {
    try { return sessionStorage.getItem(SESSION_KEY + '.direction') === 'withdraw' ? 'withdraw' : 'deposit' } catch { return 'deposit' }
  })
  function choose(next: Direction) {
    setDirection(next)
    try { sessionStorage.setItem(SESSION_KEY + '.direction', next) } catch { /* In-memory direction is enough. */ }
  }
  return <BridgeTracker key={funding ? 'vault' : direction} funding={funding} direction={funding ? 'deposit' : direction} choose={choose} swapOpen={swapOpen}/>
}

createRoot(document.getElementById('root')!).render(<App/>)
