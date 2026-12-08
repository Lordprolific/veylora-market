import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { ShieldCheck } from 'lucide-react'
import type { Address, EIP1193Provider } from 'viem'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ELYSIUM_CHAIN_ID, linkActiveElysiumWallet, linkedElysiumWallet, readMarketWallet, rememberMarketWallet, type MarketWallet } from './lib/elysium-market-auth'
import type { HypeVault, HypeVaultSnapshot, VaultCommand } from './lib/hype-vault'
import { readHypeVaultConfig } from './lib/hype-vault-config'
import { clearVaultEntry, makeInvoice, parseVaultLink, presentVaultEntry, vaultEntryEvent, vaultEntryLink, vaultLink, type VaultLink } from './lib/hype-payment-links'
import { openVaultWallet } from './lib/vault-wallet-connect'
import { MAX_PAYMENT_CODE_LENGTH, VEYLORA_PAYMENT_PREFIX, VEYLORA_RECEIVE_PREFIX } from './lib/hype-vault-tags'
import { vaultActions, vaultViewFromHash, type VaultView } from './lib/vault-navigation'
import { sendInvoiceHandoff, watchInvoiceHandoff } from './lib/vault-invoice-handoff'
import './dashboard-vault.css'

const actionDescriptions: Record<VaultView, string> = {
  pay: 'Pay someone directly from a private test HYPE balance.',
  receive: 'Share your receive tag or claim an encrypted payment.',
  invoice: 'Create a payment request with a fixed test HYPE amount.',
  deposit: 'Move test HYPE from your wallet into your private balance.',
  withdraw: 'Withdraw to an Elysium testnet address. The destination and amount are public.',
}
const config = readHypeVaultConfig()
const errorCopy = (err: unknown) => err instanceof Error ? err.message.split('\n')[0].slice(0, 220) : 'Could not complete this vault action.'
function readEntry(hash: string): { link: VaultLink | null; error: string } {
  if (!hash) return { link: null, error: '' }
  if (!config) return { link: null, error: 'Payment links are unavailable until this testnet vault is enabled.' }
  try { return { link: parseVaultLink(hash, config.pool), error: '' } }
  catch (err) { return { link: null, error: errorCopy(err) } }
}

export default function DashboardVault({ wallet, db, visible, verifiedAddress, handoffScope, onViewChange, onWalletVerified, onInvoiceReview }: { wallet?: MarketWallet; db: SupabaseClient | null; visible: boolean; verifiedAddress: string | null; handoffScope: string | null; onViewChange: (view: VaultView) => void; onWalletVerified: (id: string, address: string) => void; onInvoiceReview: (active: boolean) => void }) {
  const provider = wallet?.provider
  const [entry] = useState(() => {
    const hash = vaultViewFromHash(window.location.hash) ? '' : vaultEntryLink()
    return { ...readEntry(hash), hash }
  })
  const currentEntryHash = useRef(entry.hash)
  useEffect(() => { if (entry.error) clearVaultEntry(entry.hash) }, [entry])
  const [link, setLink] = useState(entry.link)
  const [createdInvoice, setCreatedInvoice] = useState('')
  const [reviewDismissed, setReviewDismissed] = useState(false)
  const [handoff, setHandoff] = useState<'looking' | 'opened' | 'unavailable' | null>(null)
  const [handoffRetry, setHandoffRetry] = useState(0)
  const reviewDialog = useRef<HTMLDialogElement>(null)
  const reopenAfterWallet = useRef(false)
  const invoice = link?.kind === 'invoice' ? link.invoice : undefined
  useLayoutEffect(() => { onInvoiceReview(Boolean(visible && invoice && !reviewDismissed)) }, [visible, invoice, reviewDismissed, onInvoiceReview])
  const claim = link?.kind === 'claim' ? link.ticket : undefined
  const [mode, setMode] = useState<VaultView>(() => claim ? 'receive' : entry.link ? 'pay' : vaultViewFromHash(window.location.hash) ?? 'pay')
  useEffect(() => { onViewChange(mode) }, [mode, onViewChange])
  const [vault, setVault] = useState<HypeVault | null>(null)
  const [snapshot, setSnapshot] = useState<HypeVaultSnapshot | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState(entry.error)
  const [busy, setBusy] = useState(false)
  const [signedIn, setSignedIn] = useState(false)
  const canReviewLink = Boolean(link && snapshot && !snapshot.pending)
  useEffect(() => {
    const dialog = reviewDialog.current
    if (!dialog) return
    if (visible && link && !reviewDismissed) {
      if (!dialog.open) dialog.showModal()
    } else if (dialog.open) dialog.close()
  }, [visible, reviewDismissed, link])
  useEffect(() => {
    if (!config?.hosted || !db) return
    let active = true
    void db.auth.getSession().then(({ data }) => {
      if (active) setSignedIn(Boolean(data.session?.user.email && !data.session.user.is_anonymous))
    }).catch(() => {})
    const { data } = db.auth.onAuthStateChange((_event, session) => {
      if (active) setSignedIn(Boolean(session?.user.email && !session.user.is_anonymous))
    })
    return () => { active = false; data.subscription.unsubscribe() }
  }, [db])
  const epoch = useRef(0)
  const running = useRef(false)
  const handshake = useRef<ReturnType<typeof openVaultWallet> | null>(null)
  const previousProvider = useRef(provider)
  const queuedEntry = useRef('')
  const queuedView = useRef<VaultView | null>(null)
  const vaultReady = useRef(false)
  const vaultAddress = useRef<string | null>(null)
  const restoreAttempt = useRef<{ provider: typeof provider; address: string } | null>(null)
  function removeCurrentEntry() {
    clearVaultEntry(currentEntryHash.current)
    currentEntryHash.current = ''
    setHandoff(null)
    setLink(null)
  }
  function showEntry(hash: string) {
    const next = readEntry(hash)
    currentEntryHash.current = hash
    setHandoff(null)
    if (next.error) clearVaultEntry(hash)
    setLink(next.link)
    reopenAfterWallet.current = false
    setReviewDismissed(false)
    setMode(next.link?.kind === 'claim' ? 'receive' : 'pay')
    setCreatedInvoice('')
    setNotice('')
    setError(next.error)
  }
  function showView(next: VaultView) {
    setMode(next)
    reopenAfterWallet.current = false
    setReviewDismissed(false)
    removeCurrentEntry()
    setCreatedInvoice('')
    setNotice('')
    setError('')
  }
  useLayoutEffect(() => {
    const accept = () => {
      const hash = vaultEntryLink()
      queuedView.current = null
      if (running.current) queuedEntry.current = hash
      else showEntry(hash)
    }
    const navigate = () => {
      const next = vaultViewFromHash(window.location.hash)
      if (!next) return
      queuedEntry.current = ''
      if (running.current) queuedView.current = next
      else showView(next)
    }
    window.addEventListener(vaultEntryEvent, accept)
    window.addEventListener('hashchange', navigate)
    return () => {
      window.removeEventListener(vaultEntryEvent, accept)
      window.removeEventListener('hashchange', navigate)
    }
  }, [])
  useLayoutEffect(() => {
    if (!config) return
    const onChange = () => {
      const wasReady = vaultReady.current
      vaultReady.current = false
      vaultAddress.current = null
      epoch.current += 1
      handshake.current = null
      restoreAttempt.current = null
      running.current = false
      setBusy(false)
      setVault(null)
      setSnapshot(null)
      setCreatedInvoice('')
      setError('')
      setNotice(wasReady ? 'Wallet or network changed. Select the original wallet to continue.' : '')
    }
    if (previousProvider.current !== provider) {
      previousProvider.current = provider
      // Changing the picker must invalidate the previous wallet's journal and in-flight results.
      onChange()
    }
    const onAccounts = (accounts: unknown) => {
      if (handshake.current?.acceptAccounts(accounts)) return
      const current = Array.isArray(accounts) ? accounts[0] : null
      if (vaultAddress.current && typeof current === 'string' && current.toLowerCase() === vaultAddress.current) return
      onChange()
    }
    const onChain = (chain: unknown) => {
      if (handshake.current?.acceptChain(chain)) return
      if (vaultAddress.current && typeof chain === 'string' && chain.toLowerCase() === ELYSIUM_CHAIN_ID) return
      onChange()
    }
    provider?.on?.('accountsChanged', onAccounts)
    provider?.on?.('chainChanged', onChain)
    provider?.on?.('disconnect', onChange)
    return () => {
      epoch.current += 1
      provider?.removeListener?.('accountsChanged', onAccounts)
      provider?.removeListener?.('chainChanged', onChain)
      provider?.removeListener?.('disconnect', onChange)
    }
  }, [provider])
  async function withStatus(action: (id: number) => Promise<void>) {
    if (running.current) return
    const id = ++epoch.current
    running.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try { await action(id) }
    catch (err) { if (epoch.current === id) setError(errorCopy(err)) }
    finally {
      if (epoch.current === id) {
        running.current = false
        setBusy(false)
        if (queuedEntry.current) {
          const next = queuedEntry.current
          queuedEntry.current = ''
          showEntry(next)
        } else if (queuedView.current) {
          const next = queuedView.current
          queuedView.current = null
          showView(next)
        }
      }
    }
  }
  useEffect(() => {
    if (!handoffScope || !db || !provider || !verifiedAddress || !snapshot || snapshot.pending ||
      link || typeof BroadcastChannel === 'undefined') return
    let active = true
    let stop: (() => void) | undefined
    try {
      stop = watchInvoiceHandoff(handoffScope, async hash => {
        if (!active || running.current || readEntry(hash).link?.kind !== 'invoice') return null
        const { data, error } = await db.auth.getSession()
        const session = data.session
        if (error || !session || session.user.id + ':' + verifiedAddress !== handoffScope ||
          await linkedElysiumWallet(session.access_token) !== verifiedAddress ||
          await readMarketWallet(provider) !== verifiedAddress || !active || running.current) return null
        return () => {
          presentVaultEntry(hash)
          try { window.focus() } catch { /* the browser may require a tab switch */ }
        }
      })
    } catch { return }
    return () => { active = false; stop?.() }
  }, [handoffScope, db, provider, verifiedAddress, snapshot, link])

  useEffect(() => {
    if (!visible || !invoice || verifiedAddress || !handoffScope || reviewDismissed) return
    const pendingHash = currentEntryHash.current
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setHandoff('looking')
      void sendInvoiceHandoff(handoffScope, pendingHash, controller.signal).then(opened => {
        if (!controller.signal.aborted) setHandoff(opened ? 'opened' : 'unavailable')
      })
    }, handoffRetry ? 0 : 1300)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [visible, invoice, verifiedAddress, handoffScope, reviewDismissed, handoffRetry])

  function sendSignInLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!db || !config?.hosted) return
    const email = String(new FormData(event.currentTarget).get('email') ?? '').trim()
    if (!email || email.length > 254) return
    void withStatus(async id => {
      const { error } = await db.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: window.location.origin + '/dashboard', shouldCreateUser: false },
      })
      if (error) {
        if (error.status === 429) throw new Error('Email limit reached. Try again later or connect your wallet.')
        throw new Error('Could not send a link. Use the email already on your account.')
      }
      if (epoch.current === id) setNotice('Check your inbox for a sign-in link. Open it in this browser, then return to the vault.')
    })
  }
  async function connect() {
    if (!config) return
    if (!provider) { setError('Open Veylora in an EVM wallet browser to connect. Never enter a recovery phrase here.'); return }
    // Wallet account and chain events can fire during the switch; finish by using the
    // account and network reported afterward, not stale data from before switching.
    await withStatus(async id => {
      const wallet = openVaultWallet(provider, () => epoch.current === id)
      handshake.current = wallet
      let address: string
      try { address = await wallet.connect() }
      finally { if (handshake.current === wallet) handshake.current = null }
      if (epoch.current !== id) return
      if (config.hosted) {
        if (!db) throw new Error('Veylora account services are unavailable. Please try again.')
        await linkActiveElysiumWallet(db, provider, address, () => epoch.current === id)
      }
      await openVerifiedVault(id, address, true)
    })
  }

  async function openVerifiedVault(id: number, address: string, manual = false) {
    if (!config || !provider || epoch.current !== id) return
    const boundDb = db
    const relayToken = config.hosted && boundDb ? async () => {
      const { data, error } = await boundDb.auth.getSession()
      const token = data.session?.access_token
      return !error && token && await linkedElysiumWallet(token) === address ? token : null
    } : undefined
    if (!('Buffer' in globalThis)) {
      const { Buffer } = await import('buffer')
      Object.defineProperty(globalThis, 'Buffer', { value: Buffer, configurable: true })
    }
    const { createHypeVault } = await import('./lib/hype-vault')
    if (epoch.current !== id || await readMarketWallet(provider) !== address || epoch.current !== id) return
    const client = createHypeVault(config, address as Address, provider as EIP1193Provider, relayToken)
    const next = await client.refresh()
    if (epoch.current !== id || await readMarketWallet(provider) !== address || epoch.current !== id) return
    if (wallet) {
      rememberMarketWallet(wallet)
      if (manual && config.hosted) onWalletVerified(wallet.id, address)
    }
    if (reopenAfterWallet.current) {
      reopenAfterWallet.current = false
      setReviewDismissed(false)
    }
    vaultReady.current = true
    vaultAddress.current = address
    setVault(client)
    setSnapshot(next)
  }

  useEffect(() => {
    // Resume the already-verified wallet on either deep link. This path cannot
    // request accounts, switch chains, ask for a signature, pay or claim.
    if (!visible || !config?.hosted || !db || !provider || !verifiedAddress || vault || busy) return
    const attempt = restoreAttempt.current
    if (attempt?.provider === provider && attempt.address === verifiedAddress) return
    restoreAttempt.current = { provider, address: verifiedAddress }
    void withStatus(async id => {
      const { data, error } = await db.auth.getSession()
      const token = data.session?.access_token
      if (error || !token || await linkedElysiumWallet(token) !== verifiedAddress || epoch.current !== id) return
      await openVerifiedVault(id, verifiedAddress)
    })
  }, [visible, db, provider, verifiedAddress, vault, busy])

  const refresh = () => { if (vault) void withStatus(async id => {
    const next = await vault.refresh()
    if (epoch.current === id) setSnapshot(next)
  }) }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const value = (name: string) => String(data.get(name) ?? '')
    if (!vault || mode === 'invoice' || (link && (!canReviewLink || (invoice && handoff === 'opened')))) return
    const command: VaultCommand = mode === 'receive' ? { type: 'receive', ticket: claim ?? value('ticket') } :
      mode === 'withdraw' ? { type: 'withdraw', commitment: value('note'), recipient: value('recipient') } :
      mode === 'deposit' ? { type: 'deposit', amount: value('amount') } :
      { type: 'pay', amount: invoice?.amount ?? value('amount'), recipient: invoice?.recipient ?? value('recipient'), invoice }
    void withStatus(async id => {
      try {
        const message = await vault.run(command)
        if (epoch.current === id) { setNotice(message); removeCurrentEntry(); form.reset() }
      } finally {
        const next = await vault.refresh().catch(() => null)
        if (next && epoch.current === id) setSnapshot(next)
      }
    })
  }
  function createInvoice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!config || !snapshot) return
    const data = new FormData(event.currentTarget)
    try {
      const next = makeInvoice(config.pool, snapshot.receiveTag, String(data.get('requestAmount') ?? ''))
      setCreatedInvoice(vaultLink(window.location.origin, { kind: 'invoice', invoice: next }))
      setError('')
      setNotice('')
    } catch (err) { setCreatedInvoice(''); setError(errorCopy(err)) }
  }
  function checkHash(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const hash = String(new FormData(event.currentTarget).get('hash') ?? '').trim()
    if (!vault) return
    void withStatus(async id => {
      await vault.reconcileHash(hash)
      const next = await vault.refresh()
      if (epoch.current === id) { setSnapshot(next); setNotice('The matching testnet transaction was verified.') }
    })
  }
  function copy(value: string, label: string) {
    if (!navigator.clipboard) { setError('Select and copy the field manually.'); return }
    void navigator.clipboard.writeText(value).then(() => setNotice(label)).catch(() => setError('Copy was blocked. Select and copy the field manually.'))
  }

  return <section className="hype-vault" aria-labelledby="hype-vault-title">
    <div className="hype-vault-intro">
      <div className="hype-vault-ident"><ShieldCheck size={18} aria-hidden="true"/> Veylora Vault</div>
      <span className="hype-vault-status">Elysium testnet</span>
      <h2 id="hype-vault-title">Private payments</h2>
      <p>Pay someone directly from a private test HYPE balance. No deal room required.</p>
    </div>
    <div className="hype-vault-split">
      <div className="hype-vault-balance">
        <span>Private HYPE balance</span>
        <strong>{snapshot ? snapshot.balance : '—'} <small>HYPE</small></strong>
        <p>{snapshot ? 'Confirmed notes held by this browser.' : 'A balance appears only after a verified testnet connection.'}</p>
        {config && (vault
          ? <button type="button" className="hype-vault-button" disabled={busy} onClick={refresh}>Refresh balance</button>
          : <button type="button" className="hype-vault-button" disabled={busy} onClick={()=>void connect()}>{busy ? 'Opening Vault…' : 'Connect wallet to Vault'}</button>)}
      </div>
      <div className="hype-vault-controls">
        <div className="hype-vault-panel-title">
          <h3>{vaultActions.find(action => action.key === mode)?.title}</h3>
        </div>
          {link && <div className="hype-vault-state">
            <b>{invoice ? `Review request for ${invoice.amount} test HYPE` : 'Encrypted claim link loaded'}</b>
            <p>{invoice ? 'Confirm the receive tag with the person who sent you the link. Opening it does not send a payment.' : 'Connect the same wallet and browser that generated the original receive tag. Opening the link does not claim the payment.'}</p>
            <button type="button" disabled={busy} onClick={()=>setReviewDismissed(false)}>Review link</button>
            <button type="button" disabled={busy} onClick={removeCurrentEntry}>Clear link</button>
          </div>}
        {!config ? <div className="hype-vault-state"><b>Testnet payments not enabled</b><p>{actionDescriptions[mode]}</p><p>Transactions stay disabled until the test vault and relay pass a live end-to-end test.</p></div> : !snapshot ? <div className="hype-vault-state"><b>Connect on Elysium Testnet</b><p>Use a test-only wallet. No email or real funds are needed.</p>
          {config.hosted && !signedIn && db && <details>
            <summary>Already use email to sign in?</summary>
            <form className="hype-vault-share" onSubmit={sendSignInLink}>
              <label htmlFor="hype-vault-email">Email on your existing account</label>
              <div><input id="hype-vault-email" type="email" name="email" autoComplete="email" maxLength={254} required/><button type="submit" disabled={busy}>Send sign-in link</button></div>
            </form>
          </details>}
        </div> : <>
          {mode === 'receive' && !claim && <div className="hype-vault-share">
            <label htmlFor="hype-vault-tag">Your receive tag</label>
            <div><input id="hype-vault-tag" readOnly value={snapshot.receiveTag}/><button type="button" onClick={()=>copy(snapshot.receiveTag,'Receive tag copied.')}>Copy</button></div>
          </div>}
          {mode === 'invoice' && !snapshot.pending && <div className="hype-vault-share">
            <form className="hype-vault-form" onSubmit={createInvoice}>
              <label>Request amount in test HYPE<input name="requestAmount" inputMode="decimal" maxLength={27} required placeholder="0.001" onChange={()=>setCreatedInvoice('')}/></label>
              <p>Anyone with the link can read the amount and receive tag. Share it privately. It expires in 7 days.</p>
              <button type="submit" disabled={busy}>Create payment request</button>
            </form>
            {createdInvoice && <div><input aria-label="Invoice link" value={createdInvoice} readOnly/><button type="button" disabled={busy} onClick={()=>copy(createdInvoice,'Invoice link copied.')}>Copy link</button></div>}
          </div>}
          {snapshot.pending ? <form className="hype-vault-form" onSubmit={checkHash}>
            <p>A previous operation is awaiting verification. If it landed, enter its transaction hash. Do not retry or clear browser data while it is unresolved.</p>
            <label>Testnet transaction hash<input name="hash" required maxLength={66} autoComplete="off"/></label>
            <button type="submit" className="hype-vault-button" disabled={busy}>Verify transaction</button>
          </form> : mode !== 'invoice' && !link && <form className="hype-vault-form" key={mode + (invoice?.id ?? (claim ? ':claim' : ''))} onSubmit={submit}>
            {mode === 'pay' && <label>Recipient’s receive tag<input name="recipient" maxLength={220} autoComplete="off" required placeholder={VEYLORA_RECEIVE_PREFIX + '…'} readOnly={!!invoice} defaultValue={invoice?.recipient}/></label>}
            {(mode === 'pay' || mode === 'deposit') && <label>Amount in test HYPE<input name="amount" inputMode="decimal" maxLength={27} autoComplete="off" placeholder="0.00" readOnly={mode === 'pay' && !!invoice} defaultValue={mode === 'pay' ? invoice?.amount : undefined} required/></label>}
            {mode === 'receive' && !claim && <label>Encrypted payment code<textarea name="ticket" rows={3} maxLength={MAX_PAYMENT_CODE_LENGTH} autoComplete="off" required placeholder={VEYLORA_PAYMENT_PREFIX + '…'}/></label>}
            {mode === 'withdraw' && <>
              <label>Private balance entry<select name="note" defaultValue="" required><option value="" disabled>Choose a full note</option>{snapshot.notes.map(n=><option key={n.commitment} value={n.commitment}>{n.amount} HYPE · {n.commitment.slice(0, 10)}</option>)}</select></label>
              <label>Public destination address<input name="recipient" maxLength={42} autoComplete="off" required placeholder="0x…"/></label>
              <p>Withdrawals spend the whole selected note. Current vault fee: {snapshot.feeBps / 100}%.</p>
            </>}
            {(mode === 'deposit' || mode === 'withdraw') && <label className="hype-vault-check"><input type="checkbox" required/>I understand the amount and wallet address will be public.</label>}
            {(mode === 'deposit' || (mode === 'receive' && claim)) && <p>Keep this browser’s site data to retain access to your Vault balance.</p>}
            <button type="submit" className="hype-vault-button" disabled={busy || (mode === 'withdraw' && !snapshot.notes.length)}>
              {mode === 'receive' ? 'Verify and claim' : mode === 'deposit' ? 'Review deposit in wallet' : mode === 'withdraw' ? 'Confirm public withdrawal' : 'Send test HYPE privately'}
            </button>
          </form>}
          {mode === 'pay' && !!snapshot.outbox.length && <details open className="hype-vault-share"><summary>Encrypted claim codes</summary>
            <p>Share only with the intended recipient. A transfer is not theirs to spend until they claim it.</p>
            {snapshot.outbox.slice(0, 10).map(({ticket,hash}, i) => <div key={hash}><input aria-label={`Encrypted claim code ${i+1}`} readOnly value={ticket}/><button type="button" onClick={()=>{
              try { copy(vaultLink(window.location.origin, { kind: 'claim', ticket }), 'Claim link copied.') }
              catch (err) { setError(errorCopy(err)) }
            }}>Copy claim link</button></div>)}
          </details>}
        </>}
          {link && <dialog
            ref={reviewDialog}
            className="hype-vault-review"
            aria-labelledby="hype-vault-review-title"
            onCancel={event => { event.preventDefault(); if (!busy) setReviewDismissed(true) }}
          >
            <div className="hype-vault-review-top">
              <span className="hype-vault-ident"><ShieldCheck size={16} aria-hidden="true"/> Elysium Testnet</span>
              {!invoice && <button type="button" autoFocus disabled={busy} onClick={()=>setReviewDismissed(true)}>Close</button>}
            </div>
            <h3 id="hype-vault-review-title">{invoice ? 'Review payment request' : 'Claim private payment'}</h3>
            <p>{invoice
              ? 'Check the amount and the recipient’s receive tag before you pay.'
              : 'Use the same wallet and browser that created the receive tag. This payment is not claimed until you confirm.'}</p>
            <form className="hype-vault-form" onSubmit={submit}>
              {invoice ? <>
                <label>Amount in test HYPE<input name="amount" readOnly value={invoice.amount}/></label>
                <label>Recipient’s receive tag<input name="recipient" readOnly value={invoice.recipient}/></label>
              </> : <p>Keep this browser’s site data to retain access to your Vault balance.</p>}
              {busy && <p role="status">Checking the Vault. This may take a moment.</p>}
              {error && <p role="alert">{error}</p>}
              {invoice && handoff === 'opened' ? <>
                <p role="status">The request is open in your connected Vault tab. Review it there. No payment has been sent.</p>
                <button type="button" onClick={removeCurrentEntry}>Close this copy</button>
              </> : invoice ? <>
                {!canReviewLink && !busy && <p role="status">{snapshot?.pending
                  ? 'Finish verifying the previous Vault transaction before paying.'
                  : !handoffScope ? 'Open the request in the browser profile where your Vault is signed in.'
                  : handoff === 'unavailable' ? 'No connected Vault tab was found. Open your Vault in this browser, then try again.'
                  : 'Checking for your connected Vault. Nothing has been sent.'}</p>}
                {!canReviewLink && !busy && handoff === 'unavailable' && handoffScope &&
                  <button type="button" onClick={()=>setHandoffRetry(n=>n+1)}>Find connected Vault</button>}
                <div className="hype-vault-review-actions">
                  <button type="button" autoFocus disabled={busy} onClick={() => {
                    removeCurrentEntry()
                    setReviewDismissed(false)
                    setError('')
                    setNotice('Request dismissed. No payment was sent.')
                  }}>Reject</button>
                  <button type="submit" className="hype-vault-button" disabled={busy || !canReviewLink}>Confirm payment</button>
                </div>
              </> : canReviewLink ? <button type="submit" className="hype-vault-button" disabled={busy}>Verify and claim</button> : <>
                <p>{snapshot?.pending
                  ? 'Finish verifying your previous Vault transaction first.'
                  : 'You can review the request now. Connect your Elysium Testnet wallet before confirming.'}</p>
                <button type="button" disabled={busy} onClick={() => {
                  setReviewDismissed(true)
                  if (!snapshot?.pending) {
                    reopenAfterWallet.current = true
                    requestAnimationFrame(() => {
                    const picker = document.getElementById('dash-wallet-picker')
                    picker?.scrollIntoView({ block: 'center' })
                    picker?.focus({ preventScroll: true })
                    })
                  }
                }}>{snapshot?.pending ? 'Return to Vault' : 'Choose wallet'}</button>
              </>}
            </form>
          </dialog>}
        {busy && <p role="status">Checking the vault. Proof generation may take a moment.</p>}
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </div>
  </section>
}
