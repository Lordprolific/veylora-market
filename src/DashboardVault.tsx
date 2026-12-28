import Usernames from './Usernames'
import { namesLive, resolveUsername } from './lib/username-registry'
import { Payroll, type VaultTools } from './Payroll'
import { Funds } from './Funds'
import './claim-card.css'
import { networkMessage } from './lib/public-rpc'
import { giveawayMode, type ClaimLockMode } from './lib/vault-giveaway'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Check, ShieldCheck, X } from 'lucide-react'
import { formatUnits, parseUnits, type Address, type EIP1193Provider } from 'viem'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ELYSIUM_CHAIN_ID, linkActiveElysiumWallet, linkedElysiumWallet, readMarketWallet, rememberMarketWallet, type MarketWallet } from './lib/elysium-market-auth'
import type { HypeVault, HypeVaultSnapshot, VaultCommand } from './lib/hype-vault'
import { vaultPaymentAssets } from './lib/vault-payment-assets'
import { readHypeVaultConfig } from './lib/hype-vault-config'
import { claimSharePaths, createClaimShare } from './lib/claim-share'
import { isVaultPath, clearVaultEntry, makeInvoice, parseVaultLink, presentVaultEntry, vaultEntryEvent, vaultEntryLink, vaultLink, type VaultLink } from './lib/hype-payment-links'
import { openVaultWallet } from './lib/vault-wallet-connect'
import { MAX_PAYMENT_CODE_LENGTH, VEYLORA_PAYMENT_PREFIX, VEYLORA_RECEIVE_PREFIX } from './lib/hype-vault-tags'
import { vaultActions, vaultViewFromHash, type VaultView } from './lib/vault-navigation'
import { sendInvoiceHandoff, watchInvoiceHandoff } from './lib/vault-invoice-handoff'
import './dashboard-vault.css'

const Markets = lazy(()=>import('./VaultMarkets'))
const PrivateSwap = lazy(()=>import('./PrivateSwap'))
const config = readHypeVaultConfig()
const asset = config?.asset ?? 'HYPE'
const decimals = vaultPaymentAssets[asset].decimals
const actionDescriptions: Record<VaultView, string> = {
  stake:'Compare HYPE and liquid-staked kHYPE.',
  lend:'Review USDC lending rates.',
  borrow:'Check borrowing limits and collateral risk.',
  swap:'Swap between private Vault balances.',
  payroll:'Schedule and approve private payouts.',
  funds:'Prove a minimum balance for a counterparty.',
  pay: `Pay someone directly from a private ${asset} balance.`,
  receive: 'Share your receive tag or claim an encrypted payment.',
  invoice: `Create a payment request with a fixed ${asset} amount.`,
  giveaway: `Create a single-use private ${asset} claim link.`,
  deposit: `Move ${asset} from your wallet into your private balance.`,
  withdraw: 'Withdraw to an Elysium address. The destination and amount are public.',
}
function errorCopy(err: unknown) {
  const message = networkMessage(err) ?? (err instanceof Error ? err.message.split('\n')[0] : '')
  if (/gloam/i.test(message)) return 'The Vault service returned an error. Check your activity before trying again.'
  return message.slice(0, 220) || 'Could not complete this vault action.'
}
function readEntry(hash: string): { link: VaultLink | null; error: string } {
  if (!hash) return { link: null, error: '' }
  if (!config) return { link: null, error: 'Payment links are unavailable until this mainnet vault is enabled.' }
  try { return { link: parseVaultLink(hash, config.pool, [asset]), error: '' } }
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
  const [preparedClaimShare, setPreparedClaimShare] = useState<{ hash:string; url:string } | null>(null)
  const [preparingClaimShare, setPreparingClaimShare] = useState<string | null>(null)
  const readyShares = useRef(new Map<string,string>())
  const [reviewDismissed, setReviewDismissed] = useState(false)
  const [handoff, setHandoff] = useState<'looking' | 'opened' | 'unavailable' | null>(null)
  const [handoffRetry, setHandoffRetry] = useState(0)
  const reviewDialog = useRef<HTMLDialogElement>(null)
  const paymentPanel = useRef<HTMLDivElement>(null)
  const actionHeading = useRef<HTMLHeadingElement>(null)
  const [actionNavigation, setActionNavigation] = useState(0)
  const reopenAfterWallet = useRef(false)
  const invoice = link?.kind === 'invoice' ? link.invoice : undefined
  useLayoutEffect(() => { onInvoiceReview(Boolean(visible && invoice && !reviewDismissed)) }, [visible, invoice, reviewDismissed, onInvoiceReview])
  const claim = link && link.kind !== 'invoice' ? link.ticket : undefined
  const giveaway = link?.kind === 'giveaway' ? giveawayMode(link.ticket) : null
  const [lockMode, setLockMode] = useState<'open' | ClaimLockMode>('open')
  const [mode, setMode] = useState<VaultView>(() => claim ? 'receive' : entry.link ? 'pay' : vaultViewFromHash(window.location.hash) ?? 'pay')
  const [capacity, setCapacity] = useState<bigint | 'loading' | 'unknown'>('loading')
  const [refreshCapacity, setRefreshCapacity] = useState(0)
  useEffect(() => {
    if (!visible || asset !== 'VEYLORA') return
    let active = true
    setCapacity('loading')
    void import('./lib/hype-vault').then(m => m.readVeyloraCapacity(config))
      .then(v => { if (active) setCapacity(v) })
      .catch(() => { if (active) setCapacity('unknown') })
    return () => { active = false }
  }, [visible, refreshCapacity])
  const depositBlocked = asset === 'VEYLORA' && (typeof capacity !== 'bigint' || capacity <= 0n)
  useEffect(() => { onViewChange(mode) }, [mode, onViewChange])
  const [vault, setVault] = useState<HypeVault | null>(null)
  const [snapshot, setSnapshot] = useState<HypeVaultSnapshot | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState(entry.error)
  const [busy, setBusy] = useState(false)
  const canReviewLink = Boolean(link && snapshot && !snapshot.pending)
  useEffect(() => {
    const replayAction = () => {
      if (isVaultPath(window.location.pathname)) setActionNavigation(count => count + 1)
    }
    window.addEventListener('veylora:workspace-navigation', replayAction)
    return () => window.removeEventListener('veylora:workspace-navigation', replayAction)
  }, [])
  useEffect(() => {
    // Deep payment links are handled by the review dialog, not by a scroll.
    if (!visible || link) return
    const frame = window.requestAnimationFrame(() => {
      if (reviewDialog.current?.open || !paymentPanel.current?.getClientRects().length) return
      // A tap can land before this deferred navigation runs. Never steal focus
      // from the keyboard or animate the form underneath a finger.
      if (document.activeElement?.matches('input, textarea, select, [contenteditable=true]')) return
      const instant = window.matchMedia('(prefers-reduced-motion: reduce), (max-width: 760px), (any-pointer: coarse)').matches
      actionHeading.current?.focus({ preventScroll: true })
      paymentPanel.current.scrollIntoView({ block: 'start', behavior: instant ? 'instant' : 'smooth' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [visible, link, mode, actionNavigation])

  useEffect(() => {
    const dialog = reviewDialog.current
    if (!dialog) return
    if (visible && link && !reviewDismissed) {
      if (!dialog.open) dialog.showModal()
    } else if (dialog.open) dialog.close()
  }, [visible, reviewDismissed, link])
  const epoch = useRef(0)
  const running = useRef(false)
  const handshake = useRef<ReturnType<typeof openVaultWallet> | null>(null)
  const previousProvider = useRef(provider)
  const queuedEntry = useRef('')
  const queuedView = useRef<VaultView | null>(null)
  const vaultReady = useRef(false)
  const vaultAddress = useRef<string | null>(null)
  const restoreAttempt = useRef<{ provider: typeof provider; address: string } | null>(null)
  // The login is account-bound and the note key stays in this browser profile.
  // Revoke the session-only client immediately if the signed-in account changes.
  const currentScope = useRef(handoffScope)
  useLayoutEffect(() => {
    const previous = currentScope.current
    currentScope.current = handoffScope
    if (!previous || previous === handoffScope || !vault) return
    epoch.current += 1
    restoreAttempt.current = null
    vaultReady.current = false
    vaultAddress.current = null
    running.current = false
    setBusy(false)
    setVault(null)
    setSnapshot(null)
  }, [handoffScope, vault])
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
    setHandoffRetry(0)
    if (next.error) clearVaultEntry(hash)
    setLink(next.link)
    reopenAfterWallet.current = false
    setReviewDismissed(false)
    setMode(next.link && next.link.kind !== 'invoice' ? 'receive' : 'pay')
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
    const navigateHome = () => {
      if (!isVaultPath(window.location.pathname) || window.location.hash) return
      queuedEntry.current = ''
      if (running.current) queuedView.current = 'pay'
      else showView('pay')
    }
    const restoreHome = () => { if (!vaultEntryLink()) navigateHome() }
    window.addEventListener('popstate', restoreHome)
    window.addEventListener('veylora:workspace-navigation', navigateHome)
    window.addEventListener(vaultEntryEvent, accept)
    window.addEventListener('hashchange', navigate)
    return () => {
      window.removeEventListener('popstate', restoreHome)
      window.removeEventListener('veylora:workspace-navigation', navigateHome)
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
      stop = watchInvoiceHandoff(handoffScope + (asset === 'HYPE' ? '' : ':' + asset.toLowerCase()), async hash => {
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
    if (!visible || !invoice || verifiedAddress || vault || !handoffScope || reviewDismissed || !handoffRetry) return
    const pendingHash = currentEntryHash.current
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setHandoff('looking')
      void sendInvoiceHandoff(handoffScope + (asset === 'HYPE' ? '' : ':' + asset.toLowerCase()), pendingHash, controller.signal).then(opened => {
        if (!controller.signal.aborted) setHandoff(opened ? 'opened' : 'unavailable')
      })
    }, handoffRetry ? 0 : 1300)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [visible, invoice, verifiedAddress, vault, handoffScope, reviewDismissed, handoffRetry])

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
    const initialScope = currentScope.current
    const relayToken = config.hosted && boundDb ? async () => {
      const { data, error } = await boundDb.auth.getSession()
      const token = data.session?.access_token
      const scope = currentScope.current
      if (error || !token || (initialScope && scope !== initialScope) || (scope && scope !== data.session?.user.id + ':' + address)) return null
      return await linkedElysiumWallet(token) === address ? token : null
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

  useEffect(() => {
    // This path only opens an existing local journal after server verification.
    // No provider prompt is needed to use private notes in a new tab.
    if (!visible || !config?.hosted || !db || !handoffScope || verifiedAddress || (!link && provider) || vault || busy) return
    const scope = handoffScope
    const [user, address] = scope.split(':')
    if (!/^0x[0-9a-f]{40}$/.test(address ?? '')) return
    const attempt = restoreAttempt.current
    const attemptKey = scope + (giveaway ? ':giveaway' : ':existing')
    if (attempt?.address === attemptKey) return
    restoreAttempt.current = { provider, address: attemptKey }
    const settings = config
    const sessionToken = async () => {
      const { data, error } = await db.auth.getSession()
      const session = data.session
      if (error || !session || session.user.id !== user || currentScope.current !== scope) return null
      return session.access_token
    }
    void withStatus(async id => {
      // Verify the link once on opening; don't emit an identifying lookup right
      // before each blinded relay redemption.
      const token = await sessionToken()
      if (!token || await linkedElysiumWallet(token) !== address) return
      if (!('Buffer' in globalThis)) {
        const { Buffer } = await import('buffer')
        Object.defineProperty(globalThis, 'Buffer', { value: Buffer, configurable: true })
      }
      const { createHypeVault } = await import('./lib/hype-vault')
      if (epoch.current !== id) return
      const client = createHypeVault(settings, address as Address, undefined, sessionToken, Boolean(giveaway))
      const next = await client.refresh()
      if (epoch.current !== id || currentScope.current !== scope) return
      setHandoff(null)
      setVault(client)
      setSnapshot(next)
    })
  }, [visible, link, giveaway, db, provider, handoffScope, verifiedAddress, vault, busy])

  useEffect(() => {
    if (!visible || !vault || link || !handoffScope) return
    let stopped = false
    let polling = false
    let refreshNeeded = false
    const scan = async () => {
      if (document.visibilityState !== 'visible' || polling || running.current) return
      polling = true
      const id = epoch.current
      try {
        const received = await vault.syncIncoming()
        if (received) {
          refreshNeeded = true
          if (!stopped && epoch.current === id) {
            // The client has verified the receipt and saved the new local note.
            // Don't wait for a second chain read before showing the confirmed credit.
            setSnapshot(current => {
              if (!current) return current
              const notes = current.notes.some(note => note.commitment === received.commitment)
                ? current.notes : [...current.notes, received]
              return { ...current, notes, pending: null,
                balance: formatUnits(notes.reduce((sum, note) => sum + parseUnits(note.amount, decimals), 0n), decimals) }
            })
            setNotice('Payment received in your private Vault.')
          }
        }
        if (refreshNeeded && !stopped && epoch.current === id && !running.current) {
          const next = await vault.refresh()
          if (!stopped && epoch.current === id) {
            setSnapshot(next)
            refreshNeeded = false
          }
        }
      } catch { /* Retry both receive and balance refresh after a transient RPC failure. */ }
      finally { polling = false }
    }
    void scan()
    const timer = window.setInterval(() => void scan(), 20_000)
    document.addEventListener('visibilitychange', scan)
    return () => { stopped = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', scan) }
  }, [visible, vault, link, handoffScope])

  const linkCount = snapshot?.outbox.length ?? 0
  useEffect(() => {
    if (!visible || !vault || !linkCount) return
    let stopped = false, checking = false
    const scan = async () => {
      if (checking || running.current || document.visibilityState !== 'visible') return
      const id = epoch.current
      checking = true
      try {
        const outbox = await vault.syncClaims()
        if (stopped || epoch.current !== id || !outbox) return
        setSnapshot(current => current ? {...current,outbox} : current)
        const active = new Set<string>(outbox.map(e => e.hash))
        for (const key of readyShares.current.keys()) if (!active.has(key)) readyShares.current.delete(key)
        setPreparedClaimShare(current => current && active.has(current.hash) ? current : null)
      } catch { /* Network failures never mark links as claimed. */ }
      finally { checking = false }
    }
    void scan()
    const timer = setInterval(scan, 20_000)
    document.addEventListener('visibilitychange',scan)
    return () => { stopped=true; clearInterval(timer); document.removeEventListener('visibilitychange',scan) }
  }, [visible,vault,linkCount,mode,busy])

  function unlockTracking(event: FormEvent<HTMLFormElement>, hash: string) {
    event.preventDefault()
    if (!vault) return
    const form = event.currentTarget
    const code = String(new FormData(form).get('answer') ?? '')
    form.reset()
    void withStatus(async id => {
      const outbox = await vault.syncClaims({hash,code})
      if (epoch.current !== id || !outbox) return
      setSnapshot(current => current ? {...current,outbox} : current)
      setNotice(outbox.some(e=>e.hash===hash) ? 'Claim tracking enabled.' : 'Your giveaway was claimed.')
    })
  }

  const refresh = () => { if (vault) void withStatus(async id => {
    const next = await vault.refresh()
    if (next.outbox.length) next.outbox = await vault.syncClaims().catch(() => undefined) ?? next.outbox
    if (epoch.current === id) setSnapshot(next)
  }) }
  function checkPreviousClaim() {
    if (!vault || snapshot?.pending !== 'receive') return
    void withStatus(async id => {
      const outcome = await vault.checkClaim()
      const next = await vault.refresh()
      if (epoch.current !== id) return
      setSnapshot(next)
      if (next.pending) {
        setNotice('Still waiting for confirmation. Keep this browser’s site data and check again shortly.')
        return
      }
      if (outcome === 'received' || outcome === 'spent' || outcome === 'unsettled') setReviewDismissed(true)
      setNotice(outcome === 'received' ? 'Previous claim confirmed. Check your private balance.'
        : outcome === 'spent' ? 'The previous gift was spent. This browser’s saved claim could not be confirmed. Check your balance.'
        : outcome === 'unsettled' ? 'No confirmed claim found. The original may still settle. This browser kept the recovery record. Check the balance before reopening the link.'
        : outcome === 'reverted' ? 'The previous claim reverted. You can try again.'
        : 'Vault status updated. Check your balance before continuing.')
    })
  }
  const checkClaimButton = <button type="button" className="hype-vault-button" disabled={busy} onClick={checkPreviousClaim}>Check previous claim</button>
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const value = (name: string) => String(data.get(name) ?? '')
    if (!vault || mode === 'invoice' || (link && (!canReviewLink || (invoice && handoff === 'opened')))) return
    const command: VaultCommand = mode === 'receive' ? { type: 'receive', ticket: claim ?? value('ticket'), code: value('answer') } :
      mode === 'giveaway' ? { type: 'giveaway', amount: value('amount'), lock: lockMode === 'open' ? undefined : { mode: lockMode, code: value('answer') } } :
      mode === 'withdraw' ? { type: 'withdraw', commitment: value('note'), recipient: value('recipient') } :
      mode === 'deposit' ? { type: 'deposit', amount: value('amount') } :
      { type: 'pay', amount: invoice?.amount ?? value('amount'), recipient: invoice?.recipient ?? value('recipient'), invoice }
    void withStatus(async id => {
      try {
        if (command.type === 'pay' && !invoice && command.recipient.trim().startsWith('@')) {
          const recipient = await resolveUsername(command.recipient, asset)
          if (epoch.current !== id || !window.confirm(`Send ${command.amount} ${asset} to @${recipient.name}?\nVerify the registered wallet with the recipient first.\n${recipient.owner}`)) return
          const current = await resolveUsername(command.recipient, asset)
          if (epoch.current !== id || recipient.tag !== current.tag || recipient.owner !== current.owner) throw Error('Recipient changed. Check the username again.')
          command.recipient = current.tag
        }
        const message = await vault.run(command)
        if (epoch.current === id) { setNotice(message); removeCurrentEntry(); form.reset(); setLockMode('open') }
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
      const next = makeInvoice(config.pool, snapshot.receiveTag, String(data.get('requestAmount') ?? ''), Date.now(), asset)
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
      if (epoch.current === id) { setSnapshot(next); setNotice('The matching transaction was verified.') }
    })
  }
  function copyClaimShare(hash: string, ticket: string, kind: 'claim' | 'giveaway') {
    const ready = readyShares.current.get(hash)
    if (ready) { copy(ready, 'Claim link copied.'); return }
    if (preparingClaimShare) return
    setPreparingClaimShare(hash)
    setPreparedClaimShare(null)
    setError('')
    const prepared = createClaimShare(window.location.origin,kind,ticket).catch(() => {
      const fallback = new URL(vaultLink(window.location.origin,{kind,ticket}))
      fallback.pathname = claimSharePaths[kind]
      return fallback.href
    })
    // Safari requires the clipboard request itself to start during the tap.
    // The blob data can arrive after the encrypted envelope is uploaded.
    let clipboard: Promise<boolean> = Promise.resolve(false)
    if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
      try {
        clipboard = navigator.clipboard.write([new ClipboardItem({
          'text/plain':prepared.then(url=>new Blob([url],{type:'text/plain'})),
        })]).then(()=>true,()=>false)
      } catch { /* Show a second copy action if the browser disallows it. */ }
    }
    void Promise.all([prepared,clipboard]).then(([url,copied])=>{
      if (!url.includes('#vault/')) {
        if (readyShares.current.size >= 24) readyShares.current.clear()
        readyShares.current.set(hash,url)
      }
      if (copied) setNotice(url.includes('#vault/') ? 'Full claim link copied. Short links are temporarily unavailable.' : 'Claim link copied.')
      else setPreparedClaimShare({hash,url})
    }).catch(err=>setError(errorCopy(err))).finally(()=>setPreparingClaimShare(null))
  }

  function copy(value: string, label: string) {
    if (!navigator.clipboard) { setError('Select and copy the field manually.'); return }
    void navigator.clipboard.writeText(value).then(() => setNotice(label)).catch(() => setError('Copy was blocked. Select and copy the field manually.'))
  }

  const tools:VaultTools|null=vault && snapshot && visible && !link && !snapshot.pending ? {
    vault,snapshot,busy,asset,
    perform:action=>void withStatus(id=>action(()=>epoch.current===id)),
    update:patch=>setSnapshot(prev=>prev?{...prev,...patch}:prev)
  }:null
  const shownOutbox = snapshot?.outbox.filter(entry => !entry.payroll).filter(entry => mode === 'giveaway' ? giveawayMode(entry.ticket) : !giveawayMode(entry.ticket)) ?? []
  return <section className="hype-vault" aria-labelledby="hype-vault-title">
    <div className="hype-vault-intro">
      <h2 id="hype-vault-title"><ShieldCheck size={17} aria-hidden="true"/> Private payments</h2>
    </div>
    <div className="hype-vault-split">
      <div className="hype-vault-balance">
        <span>Private {asset} balance</span>
        <strong>{snapshot ? snapshot.balance : '—'} <small>{asset}</small></strong>
        <p>{snapshot ? 'Keep this browser and site address. Clearing site data can permanently lose your funds.' : 'Connect your wallet to see your balance.'}</p>
        {snapshot?.payroll?.plans.some(p=>p.due<=new Date().toISOString().slice(0,10)&&p.end>=new Date().toISOString().slice(0,10)) && !link && <button disabled={busy} onClick={()=>setMode('payroll')}>Payroll due · Review</button>}
        {config && vault && <button type="button" className="hype-vault-button" disabled={busy} onClick={refresh}>Refresh balance</button>}
        {vault?.sessionOnly && !link && <button type="button" disabled={busy} onClick={()=>void connect()}>Connect wallet for deposits and withdrawals</button>}
      </div>
      <div className="hype-vault-controls" ref={paymentPanel}>
        <div className="hype-vault-panel-title">
          <h3 ref={actionHeading} tabIndex={-1}>{vaultActions.find(action => action.key === mode)?.title.replace('HYPE', asset)}</h3>
        </div>
          {link && <div className="hype-vault-state">
            <b>{invoice ? `Review request for ${invoice.amount} ${asset}` : giveaway ? 'Giveaway link loaded' : 'Encrypted claim link loaded'}</b>
            <p>{invoice ? 'Confirm the receive tag with the person who sent you the link. Opening it does not send a payment.' : giveaway ? 'The first person to claim this link receives the payment.' : 'Open this in the original recipient’s Vault. Opening the link does not claim the payment.'}</p>
            <button type="button" disabled={busy} onClick={()=>setReviewDismissed(false)}>Review link</button>
            <button type="button" disabled={busy} onClick={removeCurrentEntry}>Clear link</button>
          </div>}
        {asset === 'VEYLORA' && (depositBlocked || mode === 'deposit') && <div className="vl-capacity" role="status">
          <span>{capacity === 'loading' ? 'Checking deposit availability…' :
            capacity === 'unknown' ? 'Unable to check VEYLORA deposits.' :
            capacity === 0n ? 'VEYLORA deposits are currently closed.' :
            'Deposit up to ' + formatUnits(capacity, decimals) + ' VEYLORA.'}</span>
          {capacity !== 'loading' && <button type="button" disabled={busy} onClick={() => setRefreshCapacity(n => n+1)}>Recheck</button>}
        </div>}
        {mode === 'receive' && !link && !snapshot?.pending && <Usernames key={String(verifiedAddress) + snapshot?.receiveTag}
          account={verifiedAddress} provider={provider} asset={asset} disabled={busy} tag={vault?.sessionOnly ? undefined : snapshot?.receiveTag}/>}
        {(mode==='stake'||mode==='lend'||mode==='borrow')&&!link&&!snapshot?.pending&&
          <Suspense fallback={<p>Opening market…</p>}><Markets key={mode+(snapshot?.receiveTag??'guest')} mode={mode} tools={vault?.sessionOnly?null:tools}/></Suspense>}
        {mode==='swap'&&!link&&!snapshot?.pending&&(asset==='VEYLORA'?<p>Private swaps support <a href="/vault#vault-swap">HYPE</a> and <a href="/usdc/vault#vault-swap">USDC</a> only.</p>:
          <Suspense fallback={<p>Opening swap…</p>}><PrivateSwap key={snapshot?.receiveTag??'quote'} from={asset} tools={vault?.sessionOnly?null:tools} busy={busy}/></Suspense>)}
        {depositBlocked && mode === 'deposit' ? null : !config ? <div className="hype-vault-state"><b>Payments unavailable</b><p>{actionDescriptions[mode]}</p><p>Transactions stay disabled until the mainnet vault and relay pass a live end-to-end test.</p></div> : !snapshot ? <div className="hype-vault-state"><b>Open your Vault</b><p>Gas fees apply. A third-party relay processes private transfers and withdrawals. Use this browser and site address to access your Vault. Clearing site data can permanently lock you out of your funds.</p>
          {!vault && <button type="button" className="hype-vault-button hype-vault-connect" disabled={busy} onClick={()=>void connect()}>{busy ? 'Opening Vault…' : 'Connect wallet to Vault'}</button>}
        </div> : <>
          {tools && mode==='payroll' && (vault?.sessionOnly?<button onClick={()=>void connect()}>Connect wallet for payroll</button>:<>
            <Payroll agentDb={db} key={snapshot.receiveTag} {...tools} share={(hash,ticket)=>preparedClaimShare?.hash===hash?copy(preparedClaimShare.url,'Claim link copied.'):copyClaimShare(hash,ticket,'giveaway')}/>
            {preparedClaimShare && snapshot.outbox.some(e=>e.payroll&&e.hash===preparedClaimShare.hash)&&<label>Private link · {preparedClaimShare.hash.slice(-8)}<input readOnly value={preparedClaimShare.url} onFocus={e=>e.target.select()}/></label>}
          </>)}
          {tools && mode==='funds' && <Funds key={snapshot.receiveTag} {...tools}/>}
          {mode === 'receive' && !claim && <div className="hype-vault-share">
            <label htmlFor="hype-vault-tag">Your receive tag</label>
            <div><input id="hype-vault-tag" readOnly value={snapshot.receiveTag}/><button type="button" onClick={()=>copy(snapshot.receiveTag,'Receive tag copied.')}>Copy</button></div>
          </div>}
          {mode === 'invoice' && !snapshot.pending && <div className="hype-vault-share">
            <form className="hype-vault-form" onSubmit={createInvoice}>
              <label>Request amount in {asset}<input name="requestAmount" inputMode="decimal" maxLength={asset === 'VEYLORA' ? 29 : 27} required placeholder="0.001" onChange={()=>setCreatedInvoice('')}/></label>
              <p>Anyone with the link can read the amount and receive tag. Share it privately. It expires in 7 days.</p>
              <button type="submit" disabled={busy}>Create payment request</button>
            </form>
            {createdInvoice && <div><input aria-label="Invoice link" value={createdInvoice} readOnly/><button type="button" disabled={busy} onClick={()=>copy(createdInvoice,'Invoice link copied.')}>Copy link</button></div>}
          </div>}
          {snapshot.pending ? <form className="hype-vault-form" onSubmit={checkHash}>
            {snapshot.pending === 'receive' && checkClaimButton}
            <p>A previous operation is awaiting verification. If it landed, enter its transaction hash. Do not retry or clear browser data while it is unresolved.</p>
            <label>Transaction hash<input name="hash" required maxLength={66} autoComplete="off"/></label>
            <button type="submit" className="hype-vault-button" disabled={busy}>Verify transaction</button>
          </form> : mode !== 'invoice' && mode!=='payroll' && mode!=='funds' && mode!=='swap' && mode!=='stake' && mode!=='lend' && mode!=='borrow' && !link && (!vault?.sessionOnly || mode === 'receive') && <form className="hype-vault-form" key={mode + (invoice?.id ?? (claim ? ':claim' : ''))} onSubmit={submit}>
            {mode === 'pay' && <label>{namesLive ? "Recipient’s @username or receive tag" : "Recipient’s receive tag"}<input name="recipient" maxLength={1700} autoComplete="off" required placeholder={VEYLORA_RECEIVE_PREFIX + '…'} readOnly={!!invoice} defaultValue={invoice?.recipient}/></label>}
            {(mode === 'pay' || mode === 'deposit' || mode === 'giveaway') && <label>Amount in {asset}<input name="amount" inputMode="decimal" maxLength={asset === 'VEYLORA' ? 29 : 27} autoComplete="off" placeholder="0.00" readOnly={mode === 'pay' && !!invoice} defaultValue={mode === 'pay' ? invoice?.amount : undefined} required/></label>}
            {mode === 'giveaway' && <>
              <label>Who can claim<select name="protection" value={lockMode} onChange={event=>setLockMode(event.target.value as typeof lockMode)}>
                <option value="open">Anyone with the link</option>
                <option value="text">Anyone with the link and a word or phrase</option>
                <option value="digits">Anyone with the link and a number</option>
              </select></label>
              {lockMode !== 'open' && <>
                <label>{lockMode === 'digits' ? 'Claim number' : 'Claim word or phrase'}<input name="answer" type="password" inputMode={lockMode === 'digits' ? 'numeric' : 'text'} autoComplete="off" minLength={4} maxLength={lockMode === 'digits' ? 32 : 64} required/></label>
                <p>Share the answer separately. Short or guessable answers are for games, not strong protection.</p>
              </>}
              <p>One person can claim each link. Only share it where you want it claimed.</p>
            </>}
            {mode === 'receive' && !claim && <label>Encrypted payment code<textarea name="ticket" rows={3} maxLength={MAX_PAYMENT_CODE_LENGTH} autoComplete="off" required placeholder={VEYLORA_PAYMENT_PREFIX + '…'}/></label>}
            {mode === 'withdraw' && <>
              <label>Private balance entry<select name="note" defaultValue="" required><option value="" disabled>Choose a full note</option>{snapshot.notes.map(n=><option key={n.commitment} value={n.commitment}>{n.amount} {asset} · {n.commitment.slice(0, 10)}</option>)}</select></label>
              <label>Public destination address<input name="recipient" maxLength={42} autoComplete="off" required placeholder="0x…"/></label>
              <p>Withdrawals spend the whole selected note. Current vault fee: {snapshot.feeBps / 100}%.</p>
            </>}
            {(mode === 'deposit' || mode === 'withdraw') && <label className="hype-vault-check">
              <span className="vault-check-control">
                <input type="checkbox" required/>
                <Check aria-hidden="true" size={16} strokeWidth={3.5}/>
              </span>
              I understand the amount and wallet address will be public.
            </label>}
            {(mode === 'deposit' || (mode === 'receive' && claim)) && <p>Keep this browser’s site data to retain access to your Vault balance.</p>}
            <button type="submit" className="hype-vault-button" disabled={busy || (mode === 'withdraw' && !snapshot.notes.length)}>
              {mode === 'receive' ? 'Verify and claim' : mode === 'giveaway' ? 'Create giveaway link' : mode === 'deposit' ? 'Review deposit in wallet' : mode === 'withdraw' ? 'Confirm public withdrawal' : `Send ${asset} privately`}
            </button>
          </form>}
          {(mode === 'pay' || mode === 'giveaway') && !!shownOutbox.length && <details open className="hype-vault-share">
            <summary>{mode === 'giveaway' ? 'Your giveaway links' : 'Encrypted claim codes'}</summary>
            {shownOutbox.slice(0, 10).map(({ticket,hash,tracked,invoiceId}, i) => <div key={hash}>
              {mode === 'pay' && tracked && <small>Claim link #{hash.slice(-6)}</small>}
              {mode === 'pay' && <input aria-label={'Encrypted claim code ' + (i+1)} readOnly value={ticket}/>}
              {mode === 'giveaway' && <span>{giveawayMode(ticket) === 'open' ? 'Open link' : 'Answer required'} · #{hash.slice(-6)}</span>}
              {!tracked && !invoiceId && mode === 'pay' && <small>Older encrypted link · Status unavailable</small>}
              {preparedClaimShare?.hash === hash && <input aria-label="Claim link" readOnly value={preparedClaimShare.url} onFocus={event=>event.target.select()}/>}
              <button type="button" disabled={preparingClaimShare!==null} onClick={()=>{
                if (preparedClaimShare?.hash === hash) copy(preparedClaimShare.url,'Claim link copied.')
                else copyClaimShare(hash,ticket,mode === 'giveaway' ? 'giveaway' : 'claim')
              }}>{preparingClaimShare===hash ? 'Preparing link…' : 'Copy claim link'}</button>
              {mode === 'giveaway' && !tracked && giveawayMode(ticket) !== 'open' &&
                <form className="hype-vault-form" style={{gridColumn:'1 / -1'}} onSubmit={event=>unlockTracking(event,hash)}>
                  <label>Enter the original answer once to check this older link
                    <input type="password" name="answer" required autoComplete="off" maxLength={64}/>
                  </label>
                  <button type="submit" disabled={busy}>Check claim status</button>
                </form>}
            </div>)}
          </details>}
        </>}
          {link && <dialog
            ref={reviewDialog}
            className="hype-vault-review vl-receipt" data-card={invoice ? 'invoice' : giveaway ? 'giveaway' : 'claim'}
            aria-labelledby="hype-vault-review-title"
            onCancel={event => { event.preventDefault(); if (!busy) setReviewDismissed(true) }}
          >
            <div className="hype-vault-review-top">
              <span className="vl-sign"><img src="/veylora-mark.svg" width="24" height="24" alt=""/>VeyLora</span>
              {!invoice && <button type="button" aria-label="Close" autoFocus disabled={busy} onClick={()=>setReviewDismissed(true)}><X size={17}/></button>}
            </div>
            <div className="vl-art" aria-hidden="true"/>
            <div className="vl-chain">{asset}</div>
            <h3 id="hype-vault-review-title">{invoice ? 'Review payment request' : giveaway ? 'Private giveaway' : 'Private payment'}</h3>
            <p>{invoice
              ? 'Check the amount and the recipient’s receive tag before you pay.'
              : giveaway ? 'One person can claim this gift. Keep this browser’s site data to retain access to your balance.' : 'Claim this payment in the Vault that created your receive tag.'}</p>
            <form className="hype-vault-form" onSubmit={submit}>
              {notice && !invoice && <p role="status">{notice}</p>}
              {invoice ? <>
                <label>Amount in {asset}<input name="amount" readOnly value={invoice.amount}/></label>
                <label>Recipient’s receive tag<input name="recipient" readOnly value={invoice.recipient}/></label>
              </> : giveaway && giveaway !== 'open' ? <label>{giveaway === 'digits' ? 'Claim number' : 'Claim word or phrase'}
                <input name="answer" type="password" inputMode={giveaway === 'digits' ? 'numeric' : 'text'} minLength={4} maxLength={giveaway === 'digits' ? 32 : 64} autoComplete="off" required/>
              </label> : null}
              {busy && <p role="status">Checking the Vault. This may take a moment.</p>}
              {error && <p role="alert">{error}</p>}
              {invoice && handoff === 'opened' ? <>
                <p role="status">The request is open in your connected Vault tab. Review it there. No payment has been sent.</p>
                <button type="button" onClick={removeCurrentEntry}>Close this copy</button>
              </> : invoice ? <>
                {!canReviewLink && !busy && <p role="status">{snapshot?.pending
                  ? 'Finish verifying the previous Vault transaction before paying.'
                  : !handoffScope ? 'Open the request in the browser profile where your Vault is signed in.'
                  : handoff === 'unavailable' ? 'No connected Vault tab was found.'
                  : handoff === 'looking' ? 'Looking for an open Vault tab. Nothing has been sent.'
                  : 'This tab could not open your private Vault. You can look for another open Vault tab.'}</p>}
                {!canReviewLink && !busy && !snapshot?.pending && handoff !== 'looking' && handoffScope &&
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
              </> : canReviewLink ? <button type="submit" className="hype-vault-button" disabled={busy}>{giveaway ? 'Claim giveaway' : 'Verify and claim'}</button> : <>
                {snapshot?.pending === 'receive' && checkClaimButton}
                <p>{snapshot?.pending === 'receive'
                  ? 'Your previous claim needs verification. Checking it won’t submit another transaction. Keep this browser’s site data.'
                  : snapshot?.pending ? 'Finish verifying your previous Vault transaction first.'
                  : handoffScope ? 'This tab could not open the private Vault for your session.' : 'Open the claim in your signed-in Vault.'}</p>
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
