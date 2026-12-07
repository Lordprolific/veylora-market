import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowDownToLine, ArrowUpRight, KeyRound, LockKeyhole, QrCode, ShieldCheck } from 'lucide-react'
import type { Address, EIP1193Provider } from 'viem'
import type { SupabaseClient } from '@supabase/supabase-js'
import { connectElysiumMarket, linkedElysiumWallet, type MarketWallet } from './lib/elysium-market-auth'
import type { HypeVault, HypeVaultSnapshot, VaultCommand } from './lib/hype-vault'
import { HYPE_RPC, HYPE_TEST_CHAIN_ID, readHypeVaultConfig } from './lib/hype-vault-config'
import { makeInvoice, parseVaultLink, vaultEntryEvent, vaultEntryLink, vaultLink, type VaultLink } from './lib/hype-payment-links'
import './dashboard-vault.css'

type Action = 'pay' | 'receive' | 'deposit' | 'withdraw'
const actionDescriptions: Record<Action, string> = {
  pay: 'Send test HYPE without putting your wallet or amount next to the transfer on-chain.',
  receive: 'Share a receive tag, then claim the encrypted payment the payer sends you.',
  deposit: 'Move test HYPE from your connected public wallet into your private balance.',
  withdraw: 'Move a private balance entry back to an Elysium testnet address. The destination and amount are public.',
}
const actions = [
  { key: 'pay', label: 'Pay privately', icon: ArrowUpRight },
  { key: 'receive', label: 'Receive', icon: QrCode },
  { key: 'deposit', label: 'Add HYPE', icon: LockKeyhole },
  { key: 'withdraw', label: 'Withdraw', icon: ArrowDownToLine },
] as const
const config = readHypeVaultConfig()
const emailRequired = import.meta.env.VITE_HYPE_VAULT_EMAIL_LOGIN === 'true'
const chainHex = `0x${HYPE_TEST_CHAIN_ID.toString(16)}`
const errorCopy = (err: unknown) => err instanceof Error ? err.message.split('\n')[0].slice(0, 220) : 'Could not complete this vault action.'
function readEntry(hash: string): { link: VaultLink | null; error: string } {
  if (!hash) return { link: null, error: '' }
  if (!config) return { link: null, error: 'Payment links are unavailable until this testnet vault is enabled.' }
  try { return { link: parseVaultLink(hash, config.pool), error: '' } }
  catch (err) { return { link: null, error: errorCopy(err) } }
}

export default function DashboardVault({ wallet, db }: { wallet?: MarketWallet; db: SupabaseClient | null }) {
  const provider = wallet?.provider
  const [entry] = useState(() => readEntry(vaultEntryLink()))
  const [link, setLink] = useState(entry.link)
  const [createdInvoice, setCreatedInvoice] = useState('')
  const invoice = link?.kind === 'invoice' ? link.invoice : undefined
  const claim = link?.kind === 'claim' ? link.ticket : undefined
  const [mode, setMode] = useState<Action>(claim ? 'receive' : 'pay')
  const [vault, setVault] = useState<HypeVault | null>(null)
  const [snapshot, setSnapshot] = useState<HypeVaultSnapshot | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState(entry.error)
  const [busy, setBusy] = useState(false)
  const [signedIn, setSignedIn] = useState(false)
  useEffect(() => {
    if (!config?.hosted || !emailRequired || !db) return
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
  const previousProvider = useRef(provider)
  const queuedEntry = useRef('')
  function showEntry(hash: string) {
    const next = readEntry(hash)
    setLink(next.link)
    setMode(next.link?.kind === 'claim' ? 'receive' : 'pay')
    setCreatedInvoice('')
    setNotice('')
    setError(next.error)
  }
  useLayoutEffect(() => {
    const accept = () => {
      const hash = vaultEntryLink()
      if (running.current) queuedEntry.current = hash
      else showEntry(hash)
    }
    window.addEventListener(vaultEntryEvent, accept)
    return () => window.removeEventListener(vaultEntryEvent, accept)
  }, [])
  useLayoutEffect(() => {
    if (!config) return
    const onChange = () => {
      epoch.current += 1
      running.current = false
      setBusy(false)
      setVault(null)
      setSnapshot(null)
      setCreatedInvoice('')
      setError('')
      setNotice('Wallet or network changed. Reconnect to view this browser’s test vault.')
    }
    if (previousProvider.current !== provider) {
      previousProvider.current = provider
      // Changing the picker must invalidate the previous wallet's journal and in-flight results.
      onChange()
    }
    provider?.on?.('accountsChanged', onChange)
    provider?.on?.('chainChanged', onChange)
    provider?.on?.('disconnect', onChange)
    return () => {
      epoch.current += 1
      provider?.removeListener?.('accountsChanged', onChange)
      provider?.removeListener?.('chainChanged', onChange)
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
        }
      }
    }
  }
  function sendSignInLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!db || !emailRequired || !config?.hosted) return
    const email = String(new FormData(event.currentTarget).get('email') ?? '').trim()
    if (!email || email.length > 254) return
    void withStatus(async id => {
      const { error } = await db.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: window.location.origin + '/dashboard' },
      })
      if (error) throw new Error('Could not send a sign-in link. Wait a moment and try again.')
      if (epoch.current === id) setNotice('Check your inbox for a sign-in link. Open it in this browser, then return to the vault.')
    })
  }
  async function connect() {
    if (!config) return
    if (config.hosted && emailRequired && !signedIn) { setError('Sign in by email before connecting your testnet wallet.'); return }
    if (!provider) { setError('Open Veylora in an EVM wallet browser to connect. Never enter a recovery phrase here.'); return }
    // Wallet account and chain events can fire during the switch; finish by using the
    // account and network reported afterward, not stale data from before switching.
    await withStatus(async id => {
      if (await provider.request({ method: 'eth_chainId' }) !== chainHex) {
        try { await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chainHex }] }) }
        catch (err) {
          if ((err as { code?: number } | null)?.code !== 4902) throw new Error('Switch to Elysium Testnet in your wallet and reconnect.')
          await provider.request({ method: 'wallet_addEthereumChain', params: [{
            chainId: chainHex, chainName: 'Elysium Testnet',
            rpcUrls: [HYPE_RPC], nativeCurrency: { name: 'Test HYPE', symbol: 'HYPE', decimals: 18 },
          }] })
          await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chainHex }] })
        }
      }
      const accounts = await provider.request({ method: 'eth_requestAccounts' })
      if (await provider.request({ method: 'eth_chainId' }) !== chainHex) throw new Error('Select Elysium Testnet and reconnect.')
      const address = Array.isArray(accounts) ? accounts[0] : undefined
      if (typeof address !== 'string' || !/^0x[\da-f]{40}$/i.test(address)) throw new Error('No account is connected.')
      let getRelayToken: (() => Promise<string | null>) | undefined
      if (config.hosted) {
        if (!db) throw new Error('Veylora account services are unavailable. Please try again.')
        const verified = await connectElysiumMarket(db, provider)
        if (verified.address !== address.toLowerCase()) throw new Error('The connected wallet changed. Please reconnect.')
        getRelayToken = async () => {
          const { data, error } = await db.auth.getSession()
          const token = data.session?.access_token
          return !error && token && await linkedElysiumWallet(token) === verified.address ? token : null
        }
      }
      if (epoch.current !== id) return
      // The lazy-loaded Circom prover expects the Node Buffer global. Set only
      // the browser implementation, and only when a user opens a configured vault.
      if (!('Buffer' in globalThis)) {
        const { Buffer } = await import('buffer')
        Object.defineProperty(globalThis, 'Buffer', { value: Buffer, configurable: true })
      }
      const { createHypeVault } = await import('./lib/hype-vault')
      if (epoch.current !== id) return
      const client = createHypeVault(config, address as Address, provider as EIP1193Provider, getRelayToken)
      const next = await client.refresh()
      if (epoch.current === id) { setVault(client); setSnapshot(next) }
    })
  }
  const refresh = () => { if (vault) void withStatus(async id => {
    const next = await vault.refresh()
    if (epoch.current === id) setSnapshot(next)
  }) }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const value = (name: string) => String(data.get(name) ?? '')
    if (!vault) return
    const command: VaultCommand = mode === 'receive' ? { type: 'receive', ticket: claim ?? value('ticket') } :
      mode === 'withdraw' ? { type: 'withdraw', commitment: value('note'), recipient: value('recipient') } :
      mode === 'deposit' ? { type: 'deposit', amount: value('amount') } :
      { type: 'pay', amount: invoice?.amount ?? value('amount'), recipient: invoice?.recipient ?? value('recipient'), invoice }
    void withStatus(async id => {
      try {
        const message = await vault.run(command)
        if (epoch.current === id) { setNotice(message); setLink(null); form.reset() }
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
        {config && (!emailRequired || !config.hosted || signedIn) && (vault
          ? <button type="button" className="hype-vault-button" disabled={busy} onClick={refresh}>Refresh balance</button>
          : <button type="button" className="hype-vault-button" disabled={busy} onClick={()=>void connect()}>{wallet ? `Connect ${wallet.name} to vault` : 'Connect testnet wallet'}</button>)}
      </div>
      <div className="hype-vault-controls">
        <nav className="hype-vault-actions" aria-label="Private payment actions">
          {actions.map(({key,label,icon: Icon}) => <button key={key} type="button" aria-pressed={mode === key} disabled={busy} onClick={()=>{setMode(key);setLink(null);setCreatedInvoice('');setNotice('');setError('')}}>
            <Icon size={16} aria-hidden="true"/> {label}
          </button>)}
        </nav>
        {!config ? <div className="hype-vault-state"><b>Testnet payments not enabled</b><p>{actionDescriptions[mode]}</p><p>Transactions stay disabled until the test vault and relay pass a live end-to-end test.</p></div> : config.hosted && emailRequired && !signedIn && !snapshot ? <form className="hype-vault-state hype-vault-share" onSubmit={sendSignInLink}>
          <b>Sign in to the testnet vault</b>
          <p>Use email to start a session, then connect your Elysium Testnet wallet. Come back to this tab if you opened a payment link.</p>
          <label htmlFor="hype-vault-email">Email address</label>
          <div><input id="hype-vault-email" type="email" name="email" autoComplete="email" maxLength={254} required/><button type="submit" disabled={busy || !db}>Send sign-in link</button></div>
        </form> : !snapshot ? <div className="hype-vault-state"><b>Connect on Elysium Testnet</b><p>Use a test-only wallet. No real funds or recovery phrase are needed.</p></div> : <>
          {link && <div className="hype-vault-state">
            <b>{invoice ? `Review request for ${invoice.amount} test HYPE` : 'Encrypted claim link loaded'}</b>
            <p>{invoice ? 'Confirm the receive tag with the person who sent you the link. Opening it does not send a payment.' : 'Connect the same wallet and browser that generated the original receive tag. Opening the link does not claim the payment.'}</p>
            <button type="button" disabled={busy} onClick={()=>setLink(null)}>Clear link</button>
          </div>}
          {mode === 'receive' && !claim && <div className="hype-vault-share">
            <label htmlFor="hype-vault-tag">Your receive tag</label>
            <div><input id="hype-vault-tag" readOnly value={snapshot.receiveTag}/><button type="button" onClick={()=>copy(snapshot.receiveTag,'Receive tag copied.')}>Copy</button></div>
          </div>}
          {mode === 'receive' && !link && !snapshot.pending && <details className="hype-vault-share">
            <summary>Create an invoice link</summary>
            <form className="hype-vault-form" onSubmit={createInvoice}>
              <label>Request amount in test HYPE<input name="requestAmount" inputMode="decimal" maxLength={27} required placeholder="0.001" onChange={()=>setCreatedInvoice('')}/></label>
              <p>Anyone with the link can read the amount and receive tag. Share it privately. It expires in 7 days.</p>
              <button type="submit" disabled={busy}>Create payment request</button>
            </form>
            {createdInvoice && <div><input aria-label="Invoice link" value={createdInvoice} readOnly/><button type="button" disabled={busy} onClick={()=>copy(createdInvoice,'Invoice link copied.')}>Copy link</button></div>}
          </details>}
          {snapshot.pending ? <form className="hype-vault-form" onSubmit={checkHash}>
            <p>A previous operation is awaiting verification. If it landed, enter its transaction hash. Do not retry or clear browser data while it is unresolved.</p>
            <label>Testnet transaction hash<input name="hash" required maxLength={66} autoComplete="off"/></label>
            <button type="submit" className="hype-vault-button" disabled={busy}>Verify transaction</button>
          </form> : <form className="hype-vault-form" key={mode + (invoice?.id ?? (claim ? ':claim' : ''))} onSubmit={submit}>
            {mode === 'pay' && <label>Recipient’s receive tag<input name="recipient" maxLength={220} autoComplete="off" required placeholder="gloamr1.…" readOnly={!!invoice} defaultValue={invoice?.recipient}/></label>}
            {(mode === 'pay' || mode === 'deposit') && <label>Amount in test HYPE<input name="amount" inputMode="decimal" maxLength={27} autoComplete="off" placeholder="0.00" readOnly={mode === 'pay' && !!invoice} defaultValue={mode === 'pay' ? invoice?.amount : undefined} required/></label>}
            {mode === 'receive' && !claim && <label>Encrypted payment code<textarea name="ticket" rows={3} maxLength={6000} autoComplete="off" required placeholder="gloam2t.…"/></label>}
            {mode === 'withdraw' && <>
              <label>Private balance entry<select name="note" defaultValue="" required><option value="" disabled>Choose a full note</option>{snapshot.notes.map(n=><option key={n.commitment} value={n.commitment}>{n.amount} HYPE · {n.commitment.slice(0, 10)}</option>)}</select></label>
              <label>Public destination address<input name="recipient" maxLength={42} autoComplete="off" required placeholder="0x…"/></label>
              <p>Withdrawals spend the whole selected note. Current vault fee: {snapshot.feeBps / 100}%.</p>
            </>}
            {(mode === 'deposit' || mode === 'withdraw') && <label className="hype-vault-check"><input type="checkbox" required/>I understand the amount and wallet address will be public.</label>}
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
        {busy && <p role="status">Checking the vault. Proof generation may take a moment.</p>}
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </div>
    <p className="hype-vault-footnote"><KeyRound size={15} aria-hidden="true"/> Deposits and withdrawals are public. This test vault stores spendable notes in this browser. Do not clear its site data while funds remain.</p>
    {config?.hosted && <p className="hype-vault-footnote">{import.meta.env.VITE_HYPE_RELAY_PASS_VERIFY_JWK
      ? 'Sign-in is used to issue up to four one-time relay passes per linked wallet per UTC day. Payment requests use a pass instead of your wallet session. IP and timing can still reveal patterns.'
      : 'The relay checks your linked wallet before submitting. Your wallet is not published as the private transfer sender, but the relay can associate your signed-in account with the request.'}</p>}
  </section>
}
