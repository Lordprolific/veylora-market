import BasketDeploy from './BasketDeploy'
import Strategies from './Strategies'

import VaultAssetSelector from './VaultAssetSelector'
import { useWalletConnection } from './lib/use-wallet-connection'
import LaunchCountdown from './LaunchCountdown'
import { pageAsset, usdcVaultNavigationEnabled } from './lib/testnet-vault-route'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { Activity, Layers, Bot, ArrowLeftRight, ArrowUpRight, ChevronRight, CircleAlert, FileText, LayoutGrid, LockKeyhole, Menu, RefreshCw, Search, Wallet, X } from 'lucide-react'
import DashboardVault from './DashboardVault'
import PaymentNotifications from './PaymentNotifications'
import WorkspaceProfileEditor, { WorkspaceAvatar } from './WorkspaceProfile'
import { readWorkspaceProfile, workspaceProfileStorageKey, type WorkspaceProfile, type WorkspaceTheme } from './lib/workspace-profile'
import { isVaultPath, vaultEntryEvent, vaultEntryLink, vaultPath } from './lib/hype-payment-links'
import { readHypeVaultConfig } from './lib/hype-vault-config'
import { connectElysiumMarket, linkedElysiumWallet, preferredMarketWallet, readAuthorizedAccount, rememberMarketWallet, watchMarketWallets, type MarketWallet } from './lib/elysium-market-auth'
import { vaultActions, vaultViewFromHash, vaultViewHash, type VaultView } from './lib/vault-navigation'
import './dashboard.css'

type MarketRow = { id: string; title: string; quantity: string; status: string; closes_at: string; created_at: string; currency: string; category: string }
type BidRow = { id: string; market_id: string; amount: string; committed_at: string }
type OfferMarket = Pick<MarketRow, 'id' | 'title' | 'currency' | 'status'> & { winner_bid_id: string | null }
type RecordRow = { id: string; title: string; time: string; description: string; status: string; amount: string; href: string }
declare const __VEY_MARKET_PREVIEW__: boolean
const vaultEnabled = readHypeVaultConfig() !== null
const configuredVaultActions = pageAsset() !== 'HYPE' ? vaultActions.map(action => ({
  ...action,
  label: action.label.replace('HYPE', pageAsset()),
})) : vaultActions
const bridgeEnabled = __VEY_MARKET_PREVIEW__ || import.meta.env.VITE_HYPE_BRIDGE_ENABLED === 'true'
const bridgePath = '/private-bridge/'
declare const __BASKET_VISIBLE__: boolean
declare const __FACTORY_SETUP__: unknown
const setupOnly = !!__FACTORY_SETUP__
const canViewStrategies = __BASKET_VISIBLE__ && (!setupOnly || new URLSearchParams(location.search).get('setup')==='factory')
const sections = [
  { id: 'overview', name: 'Overview', icon: LayoutGrid, title: 'Your workspace', description: 'Manage your payments and marketplace requests.' },
  { id: 'vault', name: 'Vault', icon: Wallet, title: 'Vault', description: vaultEnabled ? 'Send, receive and manage private payments.' : 'Open the Vault. Sending and receiving are not enabled yet.' },
  { id: 'strategies', name: 'Strategies', icon: Layers, title: 'Strategies', description: 'Build a basket or plan your treasury.' },
  { id: 'deals', name: 'Deal Rooms', icon: FileText, title: 'Deal Rooms', description: 'Find the requests you opened, the offers you made, and their settlement status.' },
  { id: 'activity', name: 'Activity', icon: Activity, title: 'Activity', description: 'A record of HYPE requests and offers from your marketplace account.' },
] as const
const visibleSections = sections.filter(item => item.id !== 'strategies' || canViewStrategies)
type Section = typeof sections[number]['id']
const mobileVaultActions = configuredVaultActions.filter(action => ['pay','receive','invoice','giveaway'].includes(action.key))
const secondaryVaultActions = configuredVaultActions.filter(action => !mobileVaultActions.includes(action))
const vaultHref = (view: VaultView) => view === 'pay' ? vaultPath : vaultPath + vaultViewHash(view)
const dealViews = ['Requests', 'Offers', 'Settlement'] as const
type DealView = typeof dealViews[number]
const settlementStates = new Set(['awarded', 'settlement_submitted', 'settlement_confirmed', 'completed'])
const dateLabel = (value: string) => new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const statusLabel = (value: string) => value.replace(/_/g, ' ')
const marketLink = (id: string) => '/marketplace#request-' + encodeURIComponent(id)
const dateSort = (a: RecordRow, b: RecordRow) => Date.parse(b.time) - Date.parse(a.time)
const marketColumns = 'id,title,quantity,status,closes_at,created_at,currency,category'
const categories: Record<string, string> = { otc: 'OTC & token deals', 'dao-procurement': 'DAO procurement', 'web3-services': 'Web3 services' }
function readSection(): Section {
  if (vaultViewFromHash(window.location.hash)) return 'vault'
  const hash = window.location.hash.slice(1)
  if (isVaultPath(window.location.pathname)) return 'vault'
  return visibleSections.find(item => item.id === hash)?.id ?? 'overview'
}

function followWorkspaceLink(event: MouseEvent<HTMLAnchorElement>) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented) return
  event.preventDefault()
  const target = event.currentTarget
  if (target.href !== window.location.href) window.history.pushState(window.history.state, '', target.href)
  window.dispatchEvent(new Event('veylora:workspace-navigation'))
  window.dispatchEvent(new Event('hashchange'))
}

export default function Dashboard() {
  const [section, setSection] = useState(readSection)
  const mobileMenu = useRef<HTMLDialogElement>(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  useEffect(() => {
    const width = window.matchMedia('(max-width: 690px)')
    const close = () => mobileMenu.current?.close()
    const resize = () => { if (!width.matches) close() }
    width.addEventListener('change', resize)
    window.addEventListener('popstate', close)
    return () => {
      width.removeEventListener('change', resize)
      window.removeEventListener('popstate', close)
    }
  }, [])
  function followMobileMenu(event: MouseEvent<HTMLAnchorElement>) {
    followWorkspaceLink(event)
    if (!event.defaultPrevented) return
    mobileMenu.current?.close()
    if (!isVaultPath(window.location.pathname)) window.scrollTo({ top: 0, behavior: 'instant' })
  }
  const [vaultView, setVaultView] = useState<VaultView>(() => vaultViewFromHash(window.location.hash) ?? 'pay')
  const [vaultVisited, setVaultVisited] = useState(() => readSection() === 'vault')
  const [dealView, setDealView] = useState<DealView>('Requests')
  const [db] = useState(() => {
    const url = import.meta.env.VITE_SUPABASE_URL, key = import.meta.env.VITE_SUPABASE_ANON_KEY
    return url && key ? createClient(url, key) : null
  })
  const [markets, setMarkets] = useState<MarketRow[]>([])
  const [bids, setBids] = useState<BidRow[]>([])
  const [offerMarkets, setOfferMarkets] = useState<OfferMarket[]>([])
  const [userId, setUserId] = useState<string | null>(null)
  const [linkedAddress, setLinkedAddress] = useState<string | null>(null)
  const [walletInUse, setWalletInUse] = useState<{ wallet: MarketWallet; address: string }>()
  const [wallets, setWallets] = useState<MarketWallet[]>([])
  const [walletChoice, setWalletChoice] = useState('')
  const [reviewingInvoice, setReviewingInvoice] = useState(() => vaultEntryLink().startsWith('#vault/invoice/'))
  const [walletBusy, setWalletBusy] = useState(false)
  const [walletMessage, setWalletMessage] = useState('')
  const connecting = useRef(false)
  const [matchedWallet, setMatchedWallet] = useState<{ id: string; address: string }>()
  const sessionWallet = wallets.find(wallet => matchedWallet?.address === linkedAddress && wallet.id === matchedWallet?.id)
  // Invoices are bound to this browser's verified Vault session. An installed
  // provider alone is not evidence that it is the wallet for that session.
  // Keep the exact provider already in use when an invoice opens in this tab.
  // Re-probing the inventory must not swap out or disconnect that provider.
  const currentSessionWallet = walletInUse?.address === linkedAddress ? walletInUse.wallet : undefined
  const selectedWallet = reviewingInvoice ? currentSessionWallet ?? sessionWallet
    : wallets.find(wallet => wallet.id === walletChoice) ?? sessionWallet ?? preferredMarketWallet(wallets)
  const provider = selectedWallet?.provider
  const {connection,refresh: refreshConnection} = useWalletConnection(provider)
  const activeAddress = connection?.address ?? null
  const connected = Boolean(linkedAddress && activeAddress === linkedAddress)
  const verified = connected && connection?.onElysium === true
  // Restore appearance while the server checks the session. This cache cannot
  // authorize a vault, a signature, an edit, or any other account action.
  const [appearanceOwner, setAppearanceOwner] = useState<string | null>(() => {
    try { return localStorage.getItem('veylora:appearance-owner') } catch { return null }
  })
  useEffect(() => {
    if (!connected || !userId || !activeAddress) return
    const owner = userId + ':' + activeAddress
    setAppearanceOwner(owner)
    try { localStorage.setItem('veylora:appearance-owner',owner) } catch { /* Browser storage is optional. */ }
  },[connected,userId,activeAddress])
  const restoring = !!userId && !!activeAddress && !linkedAddress && appearanceOwner === userId + ':' + activeAddress
  const profileKey = workspaceProfileStorageKey(userId && (connected || restoring) ? activeAddress : null)
  const [profileEditorKey, setProfileEditorKey] = useState<string | null>(null)
  const [themePreview, setThemePreview] = useState<{ key: string; theme: WorkspaceTheme } | null>(null)
  const [savedProfile, setSavedProfile] = useState<{ key: string; value: WorkspaceProfile } | null>(null)
  const storedProfile = useMemo(() => profileKey ? readWorkspaceProfile(profileKey) : null, [profileKey])
  const profile = profileKey && savedProfile?.key === profileKey ? savedProfile.value : storedProfile

  const appearance = profileKey && profileEditorKey === profileKey && themePreview?.key === profileKey
    ? themePreview.theme : profile?.theme ?? 'classic'

  useLayoutEffect(() => {
    setThemePreview(preview => preview?.key === profileKey ? preview : null)
    setProfileEditorKey(openKey => openKey === profileKey ? openKey : null)
  }, [profileKey])

  useEffect(() => {
    if (!profileKey) return
    const sync = (event: StorageEvent) => {
      if (!event.key || event.key === profileKey) setSavedProfile({ key: profileKey, value: readWorkspaceProfile(profileKey) })
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [profileKey])
  useLayoutEffect(() => {
    if (!verified || !selectedWallet || !activeAddress) return
    setWalletInUse(old => old?.wallet.provider === selectedWallet.provider && old.address === activeAddress
      ? old : { wallet: selectedWallet, address: activeAddress })
  }, [verified, selectedWallet, activeAddress])
  const [loading, setLoading] = useState(!!db)
  const [error, setError] = useState(db ? '' : 'Marketplace account services are not configured.')
  const [query, setQuery] = useState('')
  const request = useRef(0)
  const stateOwner = useRef<string | null>(null)

  async function load(client: SupabaseClient) {
    const id = ++request.current
    const current = () => id === request.current
    setLoading(true)
    setError('')
    try {
      const { data: { session }, error: sessionError } = await client.auth.getSession()
      if (!current()) return
      if (sessionError) throw sessionError
      const nextOwner = session?.user.id ?? null
      if (stateOwner.current !== nextOwner) {
        stateOwner.current = nextOwner
        setMarkets([]); setBids([]); setOfferMarkets([]); setLinkedAddress(null)
      }
      setUserId(nextOwner)
      if (!session?.access_token || !nextOwner) return
      const linkedWallet = linkedElysiumWallet(session.access_token).catch(() => null).then(address => {
        if (!current()) return
        setLinkedAddress(address)
        if (!address) setAppearanceOwner(null)
      })
      const ownMarkets = client.from('mainnet_preview_markets').select(marketColumns)
        .eq('owner_id', nextOwner).eq('is_demo', false).eq('currency', 'HYPE').order('created_at', { ascending: false }).limit(100)
      const [owned, submitted] = await Promise.all([
        ownMarkets,
        client.from('mainnet_preview_bids').select('id,market_id,amount::text,committed_at').eq('bidder_id', nextOwner).order('committed_at', { ascending: false }).limit(100),
        linkedWallet,
      ])
      if (!current()) return
      if (owned.error || submitted.error) throw new Error('Unable to load marketplace records. Refresh to try again.')
      const ownBids = (submitted.data ?? []) as BidRow[]
      setMarkets((owned.data ?? []) as MarketRow[])
      setBids(ownBids)
      if (!ownBids.length) { setOfferMarkets([]); return }
      const references = await client.from('mainnet_preview_markets').select('id,title,currency,status,winner_bid_id').in('id', [...new Set(ownBids.map(bid => bid.market_id))])
      if (current()) setOfferMarkets(references.error ? [] : (references.data ?? []) as OfferMarket[])
    } catch (failure) {
      if (current()) setError(failure instanceof Error ? failure.message : 'Unable to load account data.')
    } finally {
      if (current()) setLoading(false)
    }
  }

  useEffect(() => {
    if (!db) return
    let timer: number | undefined
    void load(db)
    const { data } = db.auth.onAuthStateChange((event, session) => {
      // Supabase holds its auth lock during this callback. Reload only after it returns.
      if (event === 'INITIAL_SESSION') return
      const nextOwner = session?.user.id ?? null
      if (nextOwner !== stateOwner.current) {
        request.current++
        stateOwner.current = nextOwner
        setUserId(nextOwner); setMarkets([]); setBids([]); setOfferMarkets([]); setLinkedAddress(null)
      }
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void load(db), 0)
    })
    return () => { request.current++; window.clearTimeout(timer); data.subscription.unsubscribe() }
  }, [db])

  useEffect(() => watchMarketWallets(setWallets), [])
  // Repeat passive detection for extensions that inject late or expose their
  // accounts only after unlocking. No account prompt, chain switch or signature.
  useEffect(() => {
    if (!linkedAddress || (!reviewingInvoice && walletChoice)) return
    let active = true
    let generation = 0
    const preferred = preferredMarketWallet(wallets)
    const candidates = preferred ? [preferred, ...wallets.filter(wallet => wallet !== preferred)] : wallets
    const sync = async () => {
      const check = ++generation
      const found = (await Promise.all(candidates.map(async wallet => {
        let timer: ReturnType<typeof setTimeout> | undefined
        try {
          const address = await Promise.race([
            readAuthorizedAccount(wallet.provider),
            new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 900) }),
          ])
          return address === linkedAddress ? wallet.id : undefined
        } catch { return undefined }
        finally { clearTimeout(timer) }
      }))).filter((id): id is string => Boolean(id))
      if (!active || check !== generation) return
      setMatchedWallet(previous => {
        if (previous?.address === linkedAddress && found.includes(previous.id)) return previous
        return found[0] ? { id: found[0], address: linkedAddress } : undefined
      })
    }
    const check = () => { void sync() }
    check()
    const events = ['accountsChanged', 'chainChanged', 'disconnect']
    candidates.forEach(({ provider }) => events.forEach(event => provider.on?.(event, check)))
    window.addEventListener('focus', check)
    const timers = [450, 1500, 3200, 5500, 8000, 12000, 17000].map(delay => window.setTimeout(check, delay))
    return () => {
      active = false
      window.removeEventListener('focus', check)
      timers.forEach(timer => window.clearTimeout(timer))
      candidates.forEach(({ provider }) => events.forEach(event => provider.removeListener?.(event, check)))
    }
  }, [wallets, linkedAddress, walletChoice, reviewingInvoice])
  async function disconnectWallet() {
    if (!db || connecting.current) return
    connecting.current = true
    setWalletBusy(true)
    setWalletMessage('')
    try {
      const {error} = await db.auth.signOut({scope:'local'})
      if (error) throw error
      setWalletInUse(undefined)
      setMatchedWallet(undefined)
      setLinkedAddress(null)
      setSavedProfile(null)
      setAppearanceOwner(null)
      try {
        localStorage.removeItem('veylora:appearance-owner')
        localStorage.setItem('veylora:wallet-disconnected','1')
      } catch { /* Storage may be unavailable. */ }
    } catch { setWalletMessage('Could not disconnect. Please try again.') }
    finally { connecting.current = false; setWalletBusy(false) }
  }

  async function connectWallet() {
    if (connecting.current) return
    if (!selectedWallet) { setWalletMessage('Open Veylora in your wallet’s built-in browser, or install an EVM wallet extension, then reload.'); return }
    if (!db) { setWalletMessage('Veylora account services are unavailable. Please try again.'); return }
    connecting.current = true
    setWalletBusy(true)
    setWalletMessage('')
    try {
      const result = await connectElysiumMarket(db, selectedWallet.provider)
      rememberMarketWallet(selectedWallet)
      setWalletChoice(selectedWallet.id)
      setMatchedWallet({ id: selectedWallet.id, address: result.address })
      refreshConnection()
      setLinkedAddress(result.address)
      await load(db)
    } catch (failure) {
      const rejected = (failure as { code?: number })?.code === 4001
      setWalletMessage(rejected ? 'The wallet request was cancelled. You can try again.' : failure instanceof Error ? failure.message : 'Could not connect to Elysium. Check your wallet and try again.')
    } finally {
      connecting.current = false
      setWalletBusy(false)
    }
  }

  useEffect(() => {
    function update() {
      const next = readSection()
      setSection(next)
      if (next === 'vault') setVaultVisited(true)
      setQuery('')
    }
    window.addEventListener('hashchange', update)
    window.addEventListener('popstate', update)
    window.addEventListener(vaultEntryEvent, update)
    return () => {
      window.removeEventListener('hashchange', update)
      window.removeEventListener('popstate', update)
      window.removeEventListener(vaultEntryEvent, update)
    }
  }, [])

  const currentSection = sections.find(item => item.id === section) ?? sections[0]
  const due = useMemo(() => markets.filter(market => market.currency === 'HYPE' &&
    market.status === 'open' && Date.parse(market.closes_at) <= Date.now()), [markets])
  function makeRequestRow(market: MarketRow): RecordRow {
    return {
      id: market.id, title: market.title, time: market.created_at,
      description: 'HYPE · ' + (categories[market.category] ?? 'Request') + ' · Closes ' + dateLabel(market.closes_at),
      status: market.status === 'open' && Date.parse(market.closes_at) <= Date.now() ? 'Deadline passed' : statusLabel(market.status),
      amount: market.quantity, href: marketLink(market.id),
    }
  }
  const activeMarkets = markets.filter(market => market.currency === 'HYPE')
  const requestRows = activeMarkets.map(makeRequestRow)
  const marketsById = new Map(offerMarkets.map(market => [market.id, market]))
  const makeOfferRow = (bid: BidRow, market: OfferMarket): RecordRow => ({
    id: bid.id, title: market.title, time: bid.committed_at,
    description: 'HYPE · ' + 'Offer · ' + dateLabel(bid.committed_at),
    status: market.winner_bid_id === bid.id ? 'Selected' : 'Submitted',
    amount: bid.amount + ' ' + market.currency,
    href: marketLink(bid.market_id),
  })
  const currentOffers = bids.flatMap(bid => {
    const market = marketsById.get(bid.market_id)
    return market?.currency === 'HYPE' ? [{ bid, market }] : []
  })
  const offerRows = currentOffers.map(({bid, market}) => makeOfferRow(bid, market))
  const settlementRows = [
    ...activeMarkets.filter(market => settlementStates.has(market.status)).map(makeRequestRow),
    ...currentOffers.filter(({bid, market}) => market.winner_bid_id === bid.id && settlementStates.has(market.status))
      .map(({bid, market}) => ({ ...makeOfferRow(bid, market), status:statusLabel(market.status) })),
  ].sort(dateSort)
  const activity = [...requestRows, ...offerRows].sort(dateSort)
  const queryText = query.trim().toLowerCase()
  const matches = (rows: RecordRow[]) => rows.filter(row => `${row.title} ${row.description} ${row.status}`.toLowerCase().includes(queryText))
  const dealRows = dealView === 'Requests' ? requestRows : dealView === 'Offers' ? offerRows : settlementRows

  return <div className="vy-dashboard" data-workspace-theme={appearance}>
    <aside className="vy-dash-sidebar">
      <a className="vy-dash-brand" href="/" aria-label="Veylora home"><img src="/veylora-mark.svg" alt="" width={29} height={29}/><span>Veylora Market</span></a>
      <nav className="vy-dash-nav" aria-label="Dashboard">
        {visibleSections.map(({ id, name, icon: Icon }) => <Fragment key={id}>
          <a onClick={followWorkspaceLink} href={id === 'vault' ? vaultPath : id === 'overview' ? '/dashboard' : '/dashboard#' + id} aria-current={section === id ? 'page' : undefined}><Icon size={17} aria-hidden="true"/><span>{name}</span></a>
          {id === 'vault' && <div className="vy-dash-vault-nav" role="group" aria-label="Vault actions">
            {configuredVaultActions.map(({ key, label, icon: ActionIcon }) => <a key={key} onClick={followWorkspaceLink} href={key === 'pay' ? vaultPath : vaultPath + vaultViewHash(key)} aria-current={section === 'vault' && vaultView === key ? 'location' : undefined}>
              <ActionIcon size={15} aria-hidden="true"/><span>{label}</span>
            </a>)}
          </div>}
        </Fragment>)}
        <a href="/agents"><Bot size={17} aria-hidden="true"/><span>Agents</span></a>
        {bridgeEnabled && <a href={bridgePath}><ArrowLeftRight size={17} aria-hidden="true"/><span>Bridge</span></a>}
      </nav>
      <div className="vy-profile-sidebar-group">
        <a className="vy-dash-explore" href="/marketplace">Explore marketplace <ArrowUpRight size={15} aria-hidden="true"/></a>
        {connected && profileKey && profile && <button type="button" className="vy-profile-trigger" aria-label="Edit profile" aria-haspopup="dialog"
          onClick={() => setProfileEditorKey(profileKey)}>
          <WorkspaceAvatar profile={profile} />
          <span><strong>{profile.name || 'Your profile'}</strong><small>Edit profile</small></span>
          <ChevronRight size={15} aria-hidden="true" />
        </button>}
      </div>
    </aside>

    <main className="vy-dash-main">
      <div className="vy-dash-top"><span><span className="vy-crumb-root">Veylora <ChevronRight size={13} aria-hidden="true"/></span> {currentSection.name}</span><div className="vy-dash-top-actions"><PaymentNotifications key={(userId ?? '') + ':' + (linkedAddress ?? '')} account={linkedAddress} user={userId} db={db} vaultOpen={section === 'vault'}/><LaunchCountdown compact /></div></div>
      {section === 'vault' && usdcVaultNavigationEnabled && <VaultAssetSelector view={vaultView} />}
      <div className="vy-dash-heading">
        <div className={section === 'overview' ? 'vy-profile-greeting' : undefined}>
          {section === 'overview' && profile && (profile.name || profile.photo || profile.icon !== 'veylora') && <WorkspaceAvatar profile={profile} />}
          <div><h1>{section === 'overview' && profile?.name ? `Welcome, ${profile.name}` : currentSection.title}</h1><p>{currentSection.description}</p></div>
        </div>
        {section !== 'vault' && <a className="vy-dash-button vy-dash-primary vy-dash-desktop-pay" onClick={followWorkspaceLink} href={vaultPath}><LockKeyhole size={16} aria-hidden="true"/> {vaultEnabled ? 'Pay privately' : 'Vault'}</a>}
      </div>
      <section className="vy-dash-panel vy-dash-wallet" aria-labelledby="dash-wallet-title">
        <div><h2 id="dash-wallet-title">Your wallet</h2>
          <p>{connected && activeAddress ? `Verified · ${activeAddress.slice(0, 6)}…${activeAddress.slice(-4)}${verified ? '' : ' · Switch to Elysium to pay'}` : restoring ? 'Restoring wallet…' : 'Connect an EVM wallet to verify your Veylora account. Sign-in does not send HYPE.'}</p>
        </div>
        <div className="vy-dash-wallet-actions">
          <label><span>Choose wallet</span><select id="dash-wallet-picker" aria-label="Choose EVM wallet" value={selectedWallet?.id ?? ''} disabled={walletBusy || reviewingInvoice || !selectedWallet} onChange={event => { setWalletChoice(event.target.value); setWalletMessage('') }}>
            {!selectedWallet && <option value="">{reviewingInvoice ? 'Waiting for signed-in wallet' : 'No wallet detected'}</option>}
            {selectedWallet && !wallets.some(wallet => wallet.id === selectedWallet.id) && <option value={selectedWallet.id}>{selectedWallet.name}</option>}
            {wallets.map(wallet => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}
          </select></label>
          <button type="button" className="vy-dash-button" onClick={() => void (verified ? disconnectWallet() : connectWallet())} disabled={walletBusy || reviewingInvoice}>
            <Wallet size={16} aria-hidden="true"/>{walletBusy ? 'Please wait…' : verified ? 'Disconnect' : connected ? 'Switch to Elysium' : 'Connect wallet'}
          </button>
          {connected && !verified && <button type="button" className="vy-dash-button" disabled={walletBusy || reviewingInvoice} onClick={()=>void disconnectWallet()}>Disconnect</button>}
          {bridgeEnabled && <a className="vy-dash-button" href={bridgePath}><ArrowLeftRight size={16} aria-hidden="true"/> Bridge</a>}
        </div>
        {!selectedWallet && !walletMessage && <p className="vy-dash-wallet-message">Open this page in your wallet’s browser or enable an EVM wallet extension.</p>}
        {walletMessage && <p className="vy-dash-wallet-message" role="status">{walletMessage}</p>}
      </section>
      {vaultVisited && <div id="vault" className="vy-dash-vault" hidden={section !== 'vault'}><DashboardVault wallet={selectedWallet} db={db} visible={section === 'vault'} verifiedAddress={verified ? activeAddress : null} handoffScope={userId && linkedAddress ? userId + ':' + linkedAddress : null} onViewChange={setVaultView} onInvoiceReview={setReviewingInvoice} onWalletVerified={(id, address) => {
        setWalletChoice(id)
        setMatchedWallet({ id, address })
        setLinkedAddress(address)
        const justVerified = wallets.find(wallet => wallet.id === id)
        if (justVerified) {
          refreshConnection()
          setWalletInUse({ wallet: justVerified, address })
        }
      }} /></div>}
      {section !== 'vault' && <div id={section}>
        {canViewStrategies && section === 'strategies' && (new URLSearchParams(location.search).get('setup')==='factory' && __FACTORY_SETUP__ ? <BasketDeploy provider={provider}/> : <Strategies provider={provider} owner={connected?activeAddress:null} />)}
        {error && <div className="vy-dash-notice" role="status"><CircleAlert size={18} aria-hidden="true"/>{error}</div>}
        {section === 'overview' && <div className="vy-dash-overview">
          <section className="vy-dash-panel" aria-labelledby="dash-action">
            <div className="vy-dash-kicker">NEXT STEPS</div><h2 id="dash-action">Needs your action</h2>
            {loading ? <p role="status">Checking for updates…</p> : !userId ? <><p>Connect your wallet above to publish and manage HYPE requests.</p><a className="vy-dash-button" href="/marketplace?action=create">Publish HYPE request <ArrowUpRight size={15} aria-hidden="true"/></a></> :
              due.length ? <ul className="vy-dash-action-list">{due.slice(0, 5).map(market => <li key={market.id}>
                <a href={marketLink(market.id)}><span><b>Review closed request</b><small>{market.title}</small></span><ArrowUpRight size={16} aria-hidden="true"/></a>
              </li>)}</ul> : <p>{error ? 'Refresh before relying on your action list.' : 'No pending actions on your loaded requests.'}</p>}
          </section>
          <section className="vy-dash-panel vy-dash-balance" data-scroll-reveal="0" aria-labelledby="dash-private">
            <div className="vy-dash-kicker"><LockKeyhole size={13} aria-hidden="true"/> PRIVATE PAYMENTS</div><h2 id="dash-private">{vaultEnabled ? 'Private balance' : 'Private payments'}</h2>
            <p>{vaultEnabled ? 'Open your Vault to view your verified balance, receive, or make a private payment.' : 'You can explore the Vault now. Deposits, payments, and withdrawals stay off until the public test passes.'}</p>
            <a className="vy-dash-button" onClick={followWorkspaceLink} href={vaultPath}>{vaultEnabled ? 'Open Vault' : 'Explore the Vault'} <ArrowUpRight size={15} aria-hidden="true"/></a>
          </section>
        </div>}

        {(section === 'deals' || section === 'activity' || (section === 'overview' && (userId || loading))) && <section className="vy-dash-record-panel" data-scroll-reveal="0" aria-label={section === 'deals' ? 'Deal records' : 'Account activity'}>
          <div className="vy-dash-section-head"><div><h2>{section === 'activity' ? 'HYPE account activity' : section === 'deals' ? 'Your records' : 'Recent HYPE activity'}</h2><p>{section === 'deals' ? (verified ? 'Elysium wallet verified. New requests use HYPE.' : 'Verify an Elysium wallet to publish HYPE requests.') : 'Only HYPE activity from your marketplace account.'}</p></div>
            {userId && <button type="button" className="vy-dash-button" disabled={!db || loading} onClick={() => db && void load(db)}><RefreshCw size={15} aria-hidden="true"/> Refresh</button>}
          </div>
          {section === 'deals' && <div className="vy-dash-filters" role="group" aria-label="Deal records">{dealViews.map(view => <button type="button" key={view} aria-pressed={dealView === view} onClick={() => { setDealView(view); setQuery('') }}>{view}</button>)}</div>}
          {userId && section !== 'overview' && <label className="vy-dash-search"><Search size={16} aria-hidden="true"/><input aria-label="Search your records" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search your records"/></label>}
          {loading || userId ? <Records loading={loading} rows={section === 'deals' ? matches(dealRows) : matches(activity).slice(0, section === 'overview' ? 5 : 100)} empty={error ? 'Records could not be confirmed.' : queryText ? 'No matching records.' : section === 'deals' ? 'No HYPE ' + dealView.toLowerCase() + ' records yet.' : 'No HYPE account activity yet.'}/>
            : <div className="vy-dash-empty"><LockKeyhole size={20} aria-hidden="true"/><div><b>Connect to view account records</b><p>Your requests, offers, and settlements are only shown for your marketplace session.</p></div><a className="vy-dash-button" href="/marketplace">Open marketplace <ArrowUpRight size={15} aria-hidden="true"/></a></div>}
        </section>}
      </div>}

    </main>
    <nav className="vy-dash-mobile-nav" aria-label="Mobile payments">
      {mobileVaultActions.map(({ key, label, icon: Icon }) =>
        <a key={key} href={vaultHref(key)} onClick={followWorkspaceLink}
          aria-current={section === 'vault' && vaultView === key ? 'location' : undefined}>
          <Icon size={19} aria-hidden="true"/><span>{label}</span>
        </a>)}
      <button type="button" aria-haspopup="dialog" aria-controls="vy-dash-mobile-menu" aria-expanded={mobileMenuOpen}
        onClick={() => { mobileMenu.current?.showModal(); setMobileMenuOpen(true) }}>
        <Menu size={19} aria-hidden="true"/><span>Menu</span>
      </button>
    </nav>
    <dialog id="vy-dash-mobile-menu" ref={mobileMenu} className="vy-dash-mobile-menu"
      aria-labelledby="vy-dash-mobile-menu-title" onClose={() => setMobileMenuOpen(false)}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close() }}>
      <div className="vy-dash-mobile-sheet">
        <div className="vy-dash-mobile-sheet-head">
          <h2 id="vy-dash-mobile-menu-title">Menu</h2>
          <button type="button" aria-label="Close menu" onClick={() => mobileMenu.current?.close()} autoFocus>
            <X size={20} aria-hidden="true"/>
          </button>
        </div>
        <nav aria-label="Workspace and other Vault actions">
          {visibleSections.filter(({ id }) => id !== 'vault').map(({ id, name, icon: Icon }) =>
            <a key={id} href={id === 'overview' ? '/dashboard' : '/dashboard#' + id} onClick={followMobileMenu}
              aria-current={section === id ? 'page' : undefined}><Icon size={18} aria-hidden="true"/>{name}</a>)}
          {bridgeEnabled && <a href={bridgePath}><ArrowLeftRight size={18} aria-hidden="true"/>Bridge</a>}
          <a href="/agents"><Bot size={18} aria-hidden="true"/>Agents</a>
          <a href="/marketplace"><ArrowUpRight size={18} aria-hidden="true"/>Markets</a>
          <div className="vy-dash-mobile-sheet-rule" aria-hidden="true"/>
          {secondaryVaultActions.map(({ key, label, icon: Icon }) =>
            <a key={key} href={vaultHref(key)} onClick={followMobileMenu}
              aria-current={section === 'vault' && vaultView === key ? 'location' : undefined}><Icon size={18} aria-hidden="true"/>{label}</a>)}
        </nav>
      </div>
    </dialog>
    {connected && profileKey && profile && profileEditorKey === profileKey && <WorkspaceProfileEditor
      key={profileKey} profile={profile} storageKey={profileKey}
      onSave={value => setSavedProfile({ key: profileKey, value })}
      onThemePreview={theme => setThemePreview({ key: profileKey, theme })}
      onClose={() => { setThemePreview(null); setProfileEditorKey(null) }} />}
  </div>
}

function Records({ rows, loading, empty }: { rows: RecordRow[]; loading: boolean; empty: string }) {
  if (loading) return <div className="vy-dash-empty" role="status">Loading your records…</div>
  if (!rows.length) return <div className="vy-dash-empty"><FileText size={19} aria-hidden="true"/><b>{empty}</b></div>
  return <ul className="vy-dash-records">{rows.map(row => <li key={row.id}><a href={row.href}><div className="vy-dash-record-title"><b>{row.title}</b><small>{row.description}</small></div><span className="vy-dash-badge">{row.status}</span><span className="vy-dash-record-amount">{row.amount}</span><ArrowUpRight size={16} aria-hidden="true"/></a></li>)}</ul>
}
