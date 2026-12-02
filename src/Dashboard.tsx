import { useEffect, useMemo, useRef, useState } from 'react'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { Activity, ArrowUpRight, ChevronRight, CircleAlert, FileText, LayoutGrid, LockKeyhole, RefreshCw, Search, Wallet } from 'lucide-react'
import DashboardVault from './DashboardVault'
import './dashboard.css'

type MarketRow = { id: string; title: string; quantity: string; status: string; closes_at: string; created_at: string; currency: string; category: string }
type BidRow = { id: string; market_id: string; amount: number; committed_at: string }
type OfferMarket = Pick<MarketRow, 'id' | 'title' | 'currency' | 'status'> & { winner_bid_id: string | null }
type RecordRow = { id: string; title: string; time: string; description: string; status: string; amount: string; href: string }
const sections = [
  { id: 'overview', name: 'Overview', icon: LayoutGrid, title: 'Your workspace', description: 'Pick up a deal where you left it, or start a private payment.' },
  { id: 'vault', name: 'Vault', icon: Wallet, title: 'Vault', description: 'Manage private payments separately from your marketplace requests.' },
  { id: 'deals', name: 'Deal Rooms', icon: FileText, title: 'Deal Rooms', description: 'Find the requests you opened, the offers you made, and their settlement status.' },
  { id: 'activity', name: 'Activity', icon: Activity, title: 'Activity', description: 'A record of requests and offers from your marketplace account.' },
] as const
type Section = typeof sections[number]['id']
const dealViews = ['Requests', 'Offers', 'Settlement'] as const
type DealView = typeof dealViews[number]
const settlementStates = new Set(['awarded', 'settlement_submitted', 'settlement_confirmed', 'completed'])
const dateLabel = (value: string) => new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const statusLabel = (value: string) => value.replace(/_/g, ' ')
const marketLink = (id: string, title?: string) => title ? `/marketplace?search=${encodeURIComponent(title)}#request-${encodeURIComponent(id)}` : '/marketplace#markets'
const categories: Record<string, string> = { otc: 'OTC & token deals', 'dao-procurement': 'DAO procurement', 'web3-services': 'Web3 services' }
function readSection(): Section {
  const hash = window.location.hash.slice(1)
  return sections.find(item => item.id === hash)?.id ?? 'overview'
}

export default function Dashboard() {
  const [section, setSection] = useState(readSection)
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
  const [verified, setVerified] = useState(false)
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
        setMarkets([]); setBids([]); setOfferMarkets([]); setVerified(false)
      }
      setUserId(nextOwner)
      if (!session?.access_token || !nextOwner) return
      const [owned, submitted, walletStatus] = await Promise.all([
        client.from('markets').select('id,title,quantity,status,closes_at,created_at,currency,category').eq('owner_id', nextOwner).eq('is_demo', false).order('created_at', { ascending: false }).limit(100),
        client.from('bids').select('id,market_id,amount,committed_at').eq('bidder_id', nextOwner).order('committed_at', { ascending: false }).limit(100),
        fetch('/api/auth/wallet/status', { headers: { authorization: 'Bearer ' + session.access_token, accept: 'application/json' }, cache: 'no-store' })
          .then(async response => response.ok ? await response.json() as { ok?: boolean; verified?: boolean } : null).catch(() => null),
      ])
      if (!current()) return
      setVerified(Boolean(walletStatus?.ok && walletStatus.verified))
      if (owned.error || submitted.error) throw new Error('Unable to load marketplace records. Refresh to try again.')
      const ownBids = (submitted.data ?? []) as BidRow[]
      setMarkets((owned.data ?? []) as MarketRow[])
      setBids(ownBids)
      if (!ownBids.length) { setOfferMarkets([]); return }
      const references = await client.from('markets').select('id,title,currency,status,winner_bid_id').in('id', [...new Set(ownBids.map(bid => bid.market_id))])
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
        setUserId(nextOwner); setMarkets([]); setBids([]); setOfferMarkets([]); setVerified(false)
      }
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void load(db), 0)
    })
    return () => { request.current++; window.clearTimeout(timer); data.subscription.unsubscribe() }
  }, [db])

  useEffect(() => {
    function update() {
      const next = readSection()
      setSection(next)
      if (next === 'vault') setVaultVisited(true)
      setQuery('')
    }
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])

  const currentSection = sections.find(item => item.id === section) ?? sections[0]
  const due = useMemo(() => markets.flatMap(market => {
    const state = market.status.toLowerCase()
    const action = state === 'open' && Date.parse(market.closes_at) <= Date.now() ? 'Review for award' :
      state === 'awarded' ? 'Review payment' : state === 'settlement_submitted' ? 'Check confirmation' :
      state === 'settlement_confirmed' ? 'Review completion' : ''
    return action ? [{ market, action }] : []
  }), [markets])
  const requestRows: RecordRow[] = markets.map(market => ({
    id: market.id, title: market.title, time: market.created_at, description: (categories[market.category] ?? 'Request') + ' · Closes ' + dateLabel(market.closes_at),
    status: market.status === 'open' && Date.parse(market.closes_at) <= Date.now() ? 'Deadline passed' : statusLabel(market.status), amount: market.quantity,
    href: marketLink(market.id, market.title),
  }))
  const marketsById = new Map(offerMarkets.map(market => [market.id, market]))
  const offerRows: RecordRow[] = bids.map(bid => {
    const market = marketsById.get(bid.market_id)
    return { id: bid.id, title: market?.title ?? 'Offer submitted', time: bid.committed_at, description: 'Offer · ' + dateLabel(bid.committed_at),
      status: market?.winner_bid_id === bid.id ? 'Selected' : 'Submitted', amount: Number(bid.amount).toLocaleString(undefined, { maximumFractionDigits: 8 }) + (market?.currency ? ' ' + market.currency : ''), href: marketLink(bid.market_id, market?.title) }
  })
  const activity = [...requestRows.map(row => ({ ...row, description: 'Request · ' + dateLabel(row.time) })), ...offerRows].sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
  const queryText = query.trim().toLowerCase()
  const matches = (rows: RecordRow[]) => rows.filter(row => `${row.title} ${row.description} ${row.status}`.toLowerCase().includes(queryText))
  const sellerSettlements = bids.flatMap((bid, index) => {
    const market = marketsById.get(bid.market_id)
    return market?.winner_bid_id === bid.id && settlementStates.has(market.status) ?
      [{ ...offerRows[index], description: 'Selected offer · ' + dateLabel(bid.committed_at), status: statusLabel(market.status) }] : []
  })
  const settlementRows = [...requestRows.filter((_, index) => settlementStates.has(markets[index].status)), ...sellerSettlements]
  const dealRows = dealView === 'Requests' ? requestRows : dealView === 'Offers' ? offerRows : settlementRows

  return <div className="vy-dashboard">
    <aside className="vy-dash-sidebar">
      <a className="vy-dash-brand" href="/" aria-label="Veylora home"><img src="/veylora-mark.svg" alt="" width={29} height={29}/><span>Veylora Market</span></a>
      <nav className="vy-dash-nav" aria-label="Dashboard">
        {sections.map(({ id, name, icon: Icon }) => <a key={id} href={'#' + id} aria-current={section === id ? 'page' : undefined}><Icon size={17} aria-hidden="true"/><span>{name}</span></a>)}
      </nav>
      <a className="vy-dash-explore" href="/marketplace">Explore marketplace <ArrowUpRight size={15} aria-hidden="true"/></a>
    </aside>

    <main className="vy-dash-main">
      <div className="vy-dash-top"><span>Veylora <ChevronRight size={13} aria-hidden="true"/> {currentSection.name}</span><span className="vy-dash-badge">Testnet workspace</span></div>
      <div className="vy-dash-heading">
        <div><h1>{currentSection.title}</h1><p>{currentSection.description}</p></div>
        {section !== 'vault' && <a className="vy-dash-button vy-dash-primary" href="#vault"><LockKeyhole size={16} aria-hidden="true"/> Pay privately</a>}
      </div>
      {vaultVisited && <div id="vault" className="vy-dash-vault" hidden={section !== 'vault'}><DashboardVault /></div>}
      {section !== 'vault' && <div id={section}>
        {error && <div className="vy-dash-notice" role="status"><CircleAlert size={18} aria-hidden="true"/>{error}</div>}
        {section === 'overview' && <div className="vy-dash-overview">
          <section className="vy-dash-panel" aria-labelledby="dash-action">
            <div className="vy-dash-kicker">NEXT STEPS</div><h2 id="dash-action">Needs your action</h2>
            {loading ? <p role="status">Checking for updates…</p> : !userId ? <><p>Connect in the marketplace to see the requests and settlements that need your attention.</p><a className="vy-dash-button" href="/marketplace">Open marketplace <ArrowUpRight size={15} aria-hidden="true"/></a></> :
              due.length ? <ul className="vy-dash-action-list">{due.slice(0, 5).map(({ market, action }) => <li key={market.id}>
                <a href={marketLink(market.id, market.title)}><span><b>{action}</b><small>{market.title}</small></span><ArrowUpRight size={16} aria-hidden="true"/></a>
              </li>)}</ul> : <p>{error ? 'Refresh before relying on your action list.' : 'No pending actions on your loaded requests.'}</p>}
          </section>
          <section className="vy-dash-panel vy-dash-balance" data-scroll-reveal="0" aria-labelledby="dash-private">
            <div className="vy-dash-kicker"><LockKeyhole size={13} aria-hidden="true"/> PRIVATE PAYMENTS</div><h2 id="dash-private">Private balance</h2>
            <p>Open your Vault to check your balance, receive, or make a private payment. No balance is shown until the Vault can verify it.</p>
            <a className="vy-dash-button" href="#vault">Open Vault <ArrowUpRight size={15} aria-hidden="true"/></a>
          </section>
        </div>}

        {(section === 'deals' || section === 'activity' || (section === 'overview' && (userId || loading))) && <section className="vy-dash-record-panel" data-scroll-reveal="0" aria-label={section === 'deals' ? 'Deal records' : 'Account activity'}>
          <div className="vy-dash-section-head"><div><h2>{section === 'activity' ? 'Account activity' : section === 'deals' ? 'Your records' : 'Recent activity'}</h2><p>{section === 'deals' ? (verified ? 'Marketplace wallet verified.' : 'Verify your marketplace wallet to take deal actions.') : 'Only activity from your marketplace account.'}</p></div>
            {userId && <button type="button" className="vy-dash-button" disabled={!db || loading} onClick={() => db && void load(db)}><RefreshCw size={15} aria-hidden="true"/> Refresh</button>}
          </div>
          {section === 'deals' && <div className="vy-dash-filters" role="group" aria-label="Deal records">{dealViews.map(view => <button type="button" key={view} aria-pressed={dealView === view} onClick={() => { setDealView(view); setQuery('') }}>{view}</button>)}</div>}
          {userId && section !== 'overview' && <label className="vy-dash-search"><Search size={16} aria-hidden="true"/><input aria-label="Search your records" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search your records"/></label>}
          {loading || userId ? <Records loading={loading} rows={section === 'deals' ? matches(dealRows) : matches(activity).slice(0, section === 'overview' ? 5 : 100)} empty={error ? 'Records could not be confirmed.' : queryText ? 'No matching records.' : section === 'deals' ? 'No ' + dealView.toLowerCase() + ' records yet.' : 'No account activity yet.'}/>
            : <div className="vy-dash-empty"><LockKeyhole size={20} aria-hidden="true"/><div><b>Connect to view account records</b><p>Your requests, offers, and settlements are only shown for your marketplace session.</p></div><a className="vy-dash-button" href="/marketplace">Open marketplace <ArrowUpRight size={15} aria-hidden="true"/></a></div>}
        </section>}
      </div>}
      <p className="vy-dash-footnote"><LockKeyhole size={14} aria-hidden="true"/> Testnet only. A submitted payment is not a confirmed settlement.</p>
    </main>
  </div>
}

function Records({ rows, loading, empty }: { rows: RecordRow[]; loading: boolean; empty: string }) {
  if (loading) return <div className="vy-dash-empty" role="status">Loading your records…</div>
  if (!rows.length) return <div className="vy-dash-empty"><FileText size={19} aria-hidden="true"/><b>{empty}</b></div>
  return <ul className="vy-dash-records">{rows.map(row => <li key={row.id}><a href={row.href}><div className="vy-dash-record-title"><b>{row.title}</b><small>{row.description}</small></div><span className="vy-dash-badge">{row.status}</span><span className="vy-dash-record-amount">{row.amount}</span><ArrowUpRight size={16} aria-hidden="true"/></a></li>)}</ul>
}
