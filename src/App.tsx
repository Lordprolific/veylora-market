import { preferredScroll } from './SiteMotion'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import { connectElysiumMarket, linkedElysiumWallet, preferredMarketWallet, readMarketWallet, watchMarketWallets, type Provider } from './lib/elysium-market-auth'
import { Activity, ArrowLeftRight, ArrowUpRight, Check, ChevronRight, Clock3, FileText, LockKeyhole, Plus, Radio, ShieldCheck, X } from 'lucide-react'
import './styles.css'
import SitePage from './SitePage'
import Dashboard from './Dashboard'
import Homepage from './Homepage'
import SiteFooter from './SiteFooter'

type DealCategory = 'otc' | 'dao-procurement' | 'web3-services'
type Market = { id:string; title:string; description:string; quantity:string; currency:string; closesAt:string; owner:string; demo:boolean; status:string; bids:number; category:DealCategory; createdAt?:string }
const categoryLabels:Record<DealCategory,string>={'otc':'OTC & token deals','dao-procurement':'DAO procurement','web3-services':'Web3 services'}
const categoryLabel=(category:string)=>categoryLabels[category as DealCategory]??categoryLabels.otc
type Bid = { id:string; marketId:string; amount:number; demo:boolean }
const demos:Market[] = [
 {id:'demo-1',title:'Request a private token quote',description:'Compare private offers for a token transaction. Define the asset, target size, acceptable price range and settlement terms.',quantity:'25,000 HYPE · illustrative',currency:'HYPE',closesAt:new Date(Date.now()+19*3600000).toISOString(),owner:'James',demo:true,status:'Open',bids:3,category:'otc'},
 {id:'demo-2',title:'Source a smart contract security review',description:'A protocol is seeking audit providers. Scope, methodology, delivery window and relevant experience should be assessed by the buyer.',quantity:'One audit engagement',currency:'HYPE',closesAt:new Date(Date.now()+31*3600000).toISOString(),owner:'Oliver',demo:true,status:'Open',bids:2,category:'web3-services'},
 {id:'demo-3',title:'DAO infrastructure procurement',description:'A DAO is comparing providers for infrastructure support. Suppliers should describe scope, service levels, delivery plan and total cost.',quantity:'One service contract',currency:'HYPE',closesAt:new Date(Date.now()+42*3600000).toISOString(),owner:'Oliver',demo:true,status:'Open',bids:0,category:'dao-procurement'}
]
const initials=(s:string)=>s.split(' ').map(x=>x[0]).join('').slice(0,2).toUpperCase()
function localDateTime(value: number) {
 const date = new Date(value)
 return new Date(value - date.getTimezoneOffset()*60000).toISOString().slice(0,16)
}
const left=(s:string)=>Math.max(0,Math.ceil((new Date(s).getTime()-Date.now())/3600000))+'h left'
export default function App() {
 const route = window.location.pathname.replace(/\/$/, '') || '/'
 if (route === '/dashboard') return <><Dashboard /><SiteFooter /></>
 if (route !== '/' && route !== '/index.html' && route !== '/marketplace') return <div className="shell site-shell"><SitePage /></div>
 return <MarketApp isMarketplacePage={route === '/marketplace'} />
}

function MarketApp({ isMarketplacePage }: { isMarketplacePage: boolean }) {
 const [archive] = useState(() => isMarketplacePage && new URLSearchParams(location.search).get('network') === 'zcash')
 const [db] = useState<SupabaseClient | null>(() => {
  const url = import.meta.env.VITE_SUPABASE_URL, key = import.meta.env.VITE_SUPABASE_ANON_KEY
  return url && key ? createClient(url, key) : null
 })
 const [userId, setUserId] = useState<string | null>(null)
 const [linkedAddress, setLinkedAddress] = useState<string | null>(null)
 const [walletAddress, setWalletAddress] = useState<string | null>(null)
 const [walletBusy, setWalletBusy] = useState(false)
 const [publishing, setPublishing] = useState(false)
 const writeInProgress = useRef(false)
 const connectInProgress = useRef(false)
 const selectedProvider = useRef<Provider | undefined>(undefined)
 const authGeneration = useRef(0)
 const readGeneration = useRef(0)
 const notifyTimer = useRef<number | undefined>(undefined)
 const [markets, setMarkets] = useState<Market[]>(() => archive ? [] : demos)
 const [bids, setBids] = useState<Bid[]>([])
 const [search, setSearch] = useState(() => new URLSearchParams(location.search).get('search') || '')
 const [tab, setTab] = useState('Discover')
 const [modal, setModal] = useState<'create' | 'bid' | 'feedback' | null>(null)
 const [selected, setSelected] = useState<Market | null>(null)
 const [toast, setToast] = useState('')
 const [feedback, setFeedback] = useState('')
 const [refreshing, setRefreshing] = useState(false)
 const [categoryFilter, setCategoryFilter] = useState<'all' | DealCategory>('all')
 const [menuOpen, setMenuOpen] = useState(false)
 const walletVerified = Boolean(linkedAddress && linkedAddress === walletAddress)

 function notify(message: string) {
  setToast(message)
  window.clearTimeout(notifyTimer.current)
  notifyTimer.current = window.setTimeout(() => setToast(''), 5500)
 }
 useEffect(() => () => window.clearTimeout(notifyTimer.current), [])
 useEffect(() => {
  if (!isMarketplacePage || archive) return
  const params = new URLSearchParams(location.search)
  if (params.get('action') === 'create') setModal('create')
  else if (params.get('sample') === 'offer') { setSelected(demos[0]); setModal('bid') }
 }, [archive, isMarketplacePage])

 useEffect(() => {
  if (!db) return
  let live = true
  async function fromSession(session: Session | null) {
   if (!live) return
   const seq = ++authGeneration.current
   setUserId(session?.user.id ?? null)
   if (!session || archive || !isMarketplacePage) { setLinkedAddress(null); return }
   const address = await linkedElysiumWallet(session.access_token).catch(() => null)
   if (live && seq === authGeneration.current) setLinkedAddress(address)
  }
  const { data } = db.auth.onAuthStateChange((_event, session) => { void fromSession(session) })
  return () => { live = false; data.subscription.unsubscribe() }
 }, [db, archive, isMarketplacePage])

 useEffect(() => {
  if (!isMarketplacePage || archive) return
  let live = true
  let generation = 0
  let remove = () => {}
  const stop = watchMarketWallets(wallets => {
   const provider = preferredMarketWallet(wallets)?.provider
   if (provider === selectedProvider.current || !provider) return
   remove()
   selectedProvider.current = provider
   const sync = () => {
    const current = ++generation
    setWalletAddress(null)
    void readMarketWallet(provider).catch(() => null).then(address => {
     if (live && current === generation) setWalletAddress(address)
    })
   }
   const disconnect = () => { generation++; setWalletAddress(null) }
   sync()
   provider.on?.('accountsChanged', sync)
   provider.on?.('chainChanged', sync)
   provider.on?.('disconnect', disconnect)
   remove = () => {
    provider.removeListener?.('accountsChanged', sync)
    provider.removeListener?.('chainChanged', sync)
    provider.removeListener?.('disconnect', disconnect)
   }
  })
  return () => { live = false; stop(); remove(); selectedProvider.current = undefined }
 }, [archive, isMarketplacePage])

 async function connectWallet() {
  if (!db) { notify('Marketplace account services are not configured.'); return }
  if (connectInProgress.current) return
  connectInProgress.current = true
  setWalletBusy(true)
  try {
   const verified = await connectElysiumMarket(db, selectedProvider.current)
   authGeneration.current++
   setUserId(verified.session.user.id); setWalletAddress(verified.address); setLinkedAddress(verified.address)
   notify('Elysium Testnet wallet verified. You can now publish HYPE requests.')
   return verified
  } catch (error) {
   notify(error instanceof Error ? error.message : 'Could not verify your Elysium wallet.')
  } finally { connectInProgress.current = false; setWalletBusy(false) }
 }

 async function refreshMarkets(showToast = true) {
  if (!db) { if (showToast) notify('The marketplace database is not configured.'); return }
  const generation = ++readGeneration.current
  setRefreshing(true)
  try {
   const currency = archive ? 'TAZ' : 'HYPE'
   const activeId = location.hash.startsWith('#request-') ? location.hash.slice(9) : ''
   const query = db.from('markets').select('id,title,description,quantity,category,currency,closes_at,owner_id,status,created_at').eq('currency', currency).eq('is_demo', false)
   const rows = /^[0-9a-f-]{36}$/i.test(activeId)
    ? await query.eq('id', activeId).limit(1)
    : await query.order('created_at', { ascending: false }).limit(100)
   if (rows.error) throw rows.error
   if (generation !== readGeneration.current) return
   const live: Market[] = (rows.data ?? []).map(m => ({
    id: m.id, title: m.title, description: m.description, quantity: m.quantity, currency: m.currency,
    closesAt: m.closes_at, owner: m.owner_id === userId ? 'You' : 'Member', demo: false,
    status: m.status, bids: 0, category: (m.category || 'otc') as DealCategory, createdAt: m.created_at,
   }))
   setMarkets(live.concat(archive ? [] : demos))
   if (showToast) notify(live.length ? 'Loaded ' + live.length + ' ' + currency + ' request(s).' : 'No ' + currency + ' requests found.')
  } catch {
   if (showToast && generation === readGeneration.current) notify('Could not refresh marketplace records. Please try again.')
  } finally {
   if (generation === readGeneration.current) setRefreshing(false)
  }
 }
 useEffect(() => { void refreshMarkets(false); return () => { readGeneration.current++ } }, [db, userId, archive])
 useEffect(() => {
  if (isMarketplacePage && location.hash.startsWith('#request-')) document.getElementById(location.hash.slice(1))?.scrollIntoView()
 }, [isMarketplacePage, markets])

 const filtered = useMemo(() => markets.filter(m => (tab === 'Discover' || m.owner === 'You' || bids.some(b => b.marketId === m.id)) &&
  (categoryFilter === 'all' || m.category === categoryFilter) && (m.title + ' ' + m.description).toLowerCase().includes(search.toLowerCase())),
  [markets, tab, bids, search, categoryFilter])
 const active = markets.filter(m => !m.demo && m.currency === 'HYPE')
 const openOTC = active.filter(m => m.category === 'otc' && m.status === 'open' && Date.parse(m.closesAt) > Date.now())

 async function create(event: FormEvent) {
  event.preventDefault()
  if (!db || archive || writeInProgress.current) return
  const f = new FormData(event.currentTarget as HTMLFormElement)
  const title = String(f.get('title') ?? '').trim(), description = String(f.get('description') ?? '').trim(), quantity = String(f.get('quantity') ?? '').trim()
  const category = String(f.get('category')) as DealCategory
  const closes = new Date(String(f.get('closes') ?? ''))
  if (title.length < 5 || title.length > 120 || description.length < 10 || description.length > 3000 ||
   !quantity || quantity.length > 120 || !Object.prototype.hasOwnProperty.call(categoryLabels, category) ||
   !Number.isFinite(closes.valueOf()) || closes.valueOf() <= Date.now()) {
   notify('Check the requirements, supported category, and future deadline before publishing.')
   return
  }
  writeInProgress.current = true
  setPublishing(true)
  try {
   let session = (await db.auth.getSession()).data.session
   const provider = selectedProvider.current
   const signer = provider ? await readMarketWallet(provider) : null
   if (!session || !signer || signer !== linkedAddress || await linkedElysiumWallet(session.access_token) !== signer) {
    const verified = await connectWallet()
    if (!verified) return
    session = verified.session
   }
   const saved = await db.from('markets').insert({
    owner_id: session.user.id, title, description, quantity, category, closes_at: closes.toISOString(),
    currency: 'HYPE', status: 'open', is_demo: false, tie_break_rule: 'earliest_valid_bid',
   }).select('id,created_at').single()
   if (saved.error || !saved.data?.id) throw new Error('The database did not save the request. Check your verified account and try again.')
   const inserted: Market = { id: saved.data.id, title, description, quantity, category, closesAt: closes.toISOString(),
    currency: 'HYPE', status: 'open', owner: 'You', demo: false, bids: 0, createdAt: saved.data.created_at }
   setMarkets(current => [inserted, ...current.filter(m => m.id !== inserted.id)])
   setSearch(''); setCategoryFilter('all'); setTab('Discover'); setModal(null)
   notify('HYPE request published. No payment or token transfer was made.')
   window.requestAnimationFrame(() => document.getElementById('request-' + inserted.id)?.scrollIntoView({ behavior: preferredScroll(), block: 'center' }))
  } catch (error) {
   notify(error instanceof Error ? error.message : 'Could not publish your HYPE request.')
  } finally { writeInProgress.current = false; setPublishing(false) }
 }

 function submitBid(event: FormEvent) {
  event.preventDefault()
  if (!selected?.demo || archive) return
  const f = new FormData(event.currentTarget as HTMLFormElement), amount = Number(f.get('amount'))
  if (!Number.isFinite(amount) || amount <= 0 || Date.parse(selected.closesAt) <= Date.now()) {
   notify('Enter a positive sample amount for an open request.'); return
  }
  setBids(current => [...current, { id: crypto.randomUUID(), marketId: selected.id, amount, demo: true }])
  setMarkets(current => current.map(m => m.id === selected.id ? { ...m, bids: m.bids + 1 } : m))
  setModal(null)
  notify('Sample offer saved in this page only. Nothing was sent to the network.')
 }

 async function sendFeedback(event: FormEvent) {
  event.preventDefault()
  if (!db || !userId) { notify('Connect a marketplace account or use GitHub Issues for tracked feedback.'); return }
  const result = await db.from('feedback').insert({ user_id: userId, category: 'idea', message: feedback })
  if (result.error) { notify('Could not save feedback. Use GitHub Issues instead.'); return }
  setFeedback(''); setModal(null); notify('Feedback saved.')
 }
 return <div className={isMarketplacePage ? 'shell dashboard-shell marketplace-page' : 'shell editorial-shell'}><div className="mercury-gradient" aria-hidden="true"><span/><span/><span/><span/></div>
 <header><a className="brand" href="/"><span className="mark"><img src="/veylora-mark.svg" alt="" /></span><span><b>VEYLORA</b><small>{archive ? 'ZCASH ARCHIVE' : 'ELYSIUM TESTNET'}</small></span></a>{isMarketplacePage ? <><nav><button className={tab==='Discover'?'active':''} onClick={()=>setTab('Discover')}>Discover</button><button className={tab==='My activity'?'active':''} onClick={()=>setTab('My activity')}>My activity</button><button onClick={()=>setModal('feedback')}>Feedback</button><button className="header-menu-toggle" onClick={()=>setMenuOpen(v=>!v)} aria-expanded={menuOpen}>Menu <ChevronRight size={12}/></button></nav><div className="head-actions">
  {archive ? <a className="primary" href="/marketplace">Active HYPE market <ArrowUpRight size={15}/></a> : <>
    <button className="quiet wallet-connect" onClick={()=>void connectWallet()} disabled={walletBusy} title={walletVerified ? 'Elysium Testnet wallet verified' : 'Connect and verify an Elysium Testnet wallet'}>
      <span className={walletVerified ? 'wallet-indicator connected' : 'wallet-indicator'}/>{walletBusy ? 'Connecting…' : walletVerified ? 'Wallet verified' : 'Connect Elysium'}
    </button>
    <button className="primary" onClick={()=>setModal('create')}><Plus size={15}/> Create RFQ</button>
  </>}
 </div></> : <nav className="editorial-nav"><a href="/how-it-works">How it works</a><a href="#requests">Open requests</a><a href="/dashboard">Dashboard</a></nav>}{isMarketplacePage && menuOpen&&<div className="header-menu"><a href="/how-it-works">How it works</a><a href="/about">About Veylora</a><a href="/faq">FAQ</a><a href="/contact">Contact &amp; Support</a></div>}</header>
 <main>

{!isMarketplacePage && <Homepage markets={markets} categoryLabel={categoryLabel}/>}
{isMarketplacePage && <><section className="market-command-center">
  <div className="market-nav-wrap">
   <button className="market-menu-toggle" aria-expanded={menuOpen} aria-controls="market-primary-nav" onClick={()=>setMenuOpen(open=>!open)}><span><i/><i/><i/></span> Menu <ChevronRight size={14} className={menuOpen?'menu-chevron open':'menu-chevron'}/></button>
   <nav id="market-primary-nav" className={menuOpen?'market-primary-nav open':'market-primary-nav'} aria-label="Marketplace navigation">
   <a className="side-link" href="/dashboard" onClick={()=>setMenuOpen(false)}><Activity size={15}/> Dashboard</a>
   <button className="side-link" onClick={()=>{setMenuOpen(false);setCategoryFilter('otc');setTab('Discover');document.getElementById('markets')?.scrollIntoView({behavior:preferredScroll()})}}><ArrowLeftRight size={15}/> OTC &amp; Token Deals</button>
   <button className="side-link" onClick={()=>{setMenuOpen(false);setCategoryFilter('dao-procurement');setTab('Discover');document.getElementById('markets')?.scrollIntoView({behavior:preferredScroll()})}}><ShieldCheck size={15}/> DAO Procurement</button>
   <button className="side-link" onClick={()=>{setMenuOpen(false);setCategoryFilter('web3-services');setTab('Discover');document.getElementById('markets')?.scrollIntoView({behavior:preferredScroll()})}}><FileText size={15}/> Web3 Services</button>
   <div className="side-divider"/>
   <button className="side-link" onClick={()=>{setMenuOpen(false);setTab('My activity');document.getElementById('markets')?.scrollIntoView({behavior:preferredScroll()})}}><LockKeyhole size={15}/> My Offers</button>
   <button className="side-link" onClick={()=>{setMenuOpen(false);setTab('My activity');document.getElementById('markets')?.scrollIntoView({behavior:preferredScroll()})}}><FileText size={15}/> My Deals</button>
   <a className="side-link" href={archive ? "/marketplace" : "/marketplace?network=zcash"}><Radio size={15}/> {archive ? "Active HYPE market" : "TAZ archive"}</a>
   <div className="side-divider"/>
   <a className="side-link" href="/how-it-works" onClick={()=>setMenuOpen(false)}><FileText size={15}/> How it works</a>
   <a className="side-link" href="/about" onClick={()=>setMenuOpen(false)}><Activity size={15}/> About Veylora</a>
   <a className="side-link" href="/faq" onClick={()=>setMenuOpen(false)}><ShieldCheck size={15}/> FAQ</a>
   <a className="side-link" href="/contact" onClick={()=>setMenuOpen(false)}><ArrowUpRight size={15}/> Contact &amp; Support</a>
   </nav>
  </div>
  <div className="market-dashboard">
   <div className="market-workspace-intro">
    <span className="eyebrow">{archive ? 'LEGACY / ZCASH TESTNET' : 'ELYSIUM TESTNET / HYPE'}</span>
    <h1>{archive ? 'TAZ archive' : 'Marketplace'}</h1>
    <p>{archive ? 'Historical Zcash testnet requests are read-only and retain their original TAZ denomination.' : 'Publish and browse testnet HYPE requests across OTC, DAO procurement, and Web3 services.'}</p>
    <p><a className="text-btn" href={archive ? '/marketplace' : '/marketplace?network=zcash'}>{archive ? '← Return to active HYPE requests' : 'View historical TAZ records →'}</a></p>
   </div>
   {!archive && <><div className="dashboard-overview" data-scroll-reveal="0">
    <div className="overview-cell"><span>DATABASE REQUESTS</span><b>{active.length}</b><small>Saved marketplace records</small></div>
    <div className="overview-cell"><span>OPEN REQUESTS</span><b>{active.filter(m=>m.status==='open' && Date.parse(m.closesAt)>Date.now()).length}</b><small>Open in the database</small></div>
    <div className="overview-cell"><span>HYPE OFFERS</span><b>Paused</b><small>Until the private settlement workflow is ready</small></div>
    <div className="overview-cell"><span>NETWORK</span><b className="network-state"><i/> Elysium</b><small>HYPE · testnet only</small></div>
   </div>
   <div className="dashboard-main-grid">
    <section className="dashboard-panel live-board" data-scroll-reveal="0"><div className="dashboard-panel-head"><div><span className="eyebrow muted">MARKETPLACE</span><h3>Live OTC deal board</h3></div><button className="text-btn" onClick={()=>{setCategoryFilter('otc');document.getElementById('markets')?.scrollIntoView({behavior:preferredScroll()})}}>View all <ArrowUpRight size={14}/></button></div>
     <div className="board-caption"><span>REQUEST</span><span>SCOPE / SIZE</span><span>TIME LEFT</span><span>STATUS</span></div>
     <div className="board-rows">{openOTC.slice(0,4).map(m=><button className="board-row" key={m.id} onClick={()=>{setSelected(m);document.getElementById('markets')?.scrollIntoView({behavior:preferredScroll()})}}><span className="board-title"><i className="asset-dot">{m.title.slice(0,1).toUpperCase()}</i><span><b>{m.title}</b><small>OTC &amp; token deals</small></span></span><span>{m.quantity}</span><span>{left(m.closesAt)}</span><span className="board-status">{m.status}</span></button>)}
      {openOTC.length===0&&<div className="board-empty"><LockKeyhole size={18}/><b>No live HYPE OTC requests yet</b><span>Preview listings are not counted as live deals.</span><button className="quiet" onClick={()=>setModal('create')}>Create the first request <ArrowUpRight size={13}/></button></div>}
     </div>
     <div className="dashboard-panel-foot"><span>Offer amounts remain private from other bidders</span><button onClick={()=>void refreshMarkets()} disabled={refreshing}>{refreshing?'Refreshing…':'Refresh data'}</button></div>
    </section>
    <section className="dashboard-panel recent-panel" data-scroll-reveal="1"><div className="dashboard-panel-head"><div><span className="eyebrow muted">DATABASE SNAPSHOT</span><h3>Recent requests</h3></div><Activity size={17}/></div>
     <div className="recent-request-list">{active.slice(0,4).map(m=><div className="recent-request" key={m.id}><span className="recent-mark"><FileText size={14}/></span><span><b>{m.title}</b><small>{categoryLabel(m.category)} · {m.owner}</small></span><small>{m.createdAt?new Date(m.createdAt).toLocaleDateString():'Saved record'}</small></div>)}
      {active.length===0&&<div className="recent-empty">No HYPE requests have been published yet. Preview requests are kept separate from this feed.</div>}
     </div>
     <div className="recent-disclaimer">This panel uses saved request records only. Offer, award and settlement events are not inferred.</div>
    </section>
   </div>
   <section className="dashboard-categories" data-scroll-reveal="0"><div className="dashboard-panel-head"><div><span className="eyebrow muted">EXPLORE BY CATEGORY</span><h3>One workflow. Three markets.</h3></div></div><div className="dashboard-category-grid">
    <button onClick={()=>{setCategoryFilter('otc');document.getElementById('markets')?.scrollIntoView({behavior:preferredScroll()})}}><span className="category-symbol"><ArrowLeftRight size={20}/></span><b>OTC &amp; Token Deals</b><small>Compare token requests and offers.</small><span>Explore <ArrowUpRight size={13}/></span></button>
    <button onClick={()=>{setCategoryFilter('dao-procurement');document.getElementById('markets')?.scrollIntoView({behavior:preferredScroll()})}}><span className="category-symbol"><ShieldCheck size={20}/></span><b>DAO Procurement</b><small>Source services and infrastructure.</small><span>Explore <ArrowUpRight size={13}/></span></button>
    <button onClick={()=>{setCategoryFilter('web3-services');document.getElementById('markets')?.scrollIntoView({behavior:preferredScroll()})}}><span className="category-symbol"><FileText size={20}/></span><b>Web3 Services</b><small>Find builders, auditors and providers.</small><span>Explore <ArrowUpRight size={13}/></span></button>
   </div></section></>}
  </div>
 </section>
 <section id="markets" className="markets" data-scroll-reveal="0">
  <div className="section-head"><div><div className="eyebrow muted">{archive ? 'READ-ONLY RECORDS' : 'ELYSIUM TESTNET'}</div>
    <h2>{archive ? 'Historical TAZ requests' : tab === 'Discover' ? 'HYPE requests' : 'Your HYPE requests'} <sup>{String(filtered.length).padStart(2,'0')}</sup></h2>
    <p>{archive ? 'Original Zcash testnet requests, never converted to HYPE.' : 'Saved requests and clearly labelled samples. Publishing a request does not send funds.'}</p></div>
    <div className="market-tools"><input className="search" aria-label="Search requests" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search requests"/><button className="quiet refresh-markets" onClick={()=>void refreshMarkets()} disabled={refreshing}>{refreshing?'Refreshing…':'Refresh markets'}</button></div>
  </div>
  <div className="category-filters" aria-label="Filter requests by category">{(['all', 'otc', 'dao-procurement', 'web3-services'] as const).map(kind =>
    <button key={kind} className={categoryFilter===kind?'selected':''} aria-pressed={categoryFilter===kind} onClick={()=>setCategoryFilter(kind)}>{kind==='all'?'All deals':categoryLabel(kind)}</button>)}</div>
  <div className="notice"><Radio size={18}/><div><b>{archive ? 'Historical record' : 'Testnet only'}</b><p>{archive ? 'No new requests, offers or payments are accepted in the archive.' : 'HYPE requests can be published by a verified Elysium wallet. Live offers and private settlement are not enabled in this release. Do not send mainnet funds.'}</p></div><span>{archive ? 'TAZ / ARCHIVE' : 'HYPE / BETA'}</span></div>
  <div className="grid">{filtered.map(m=><article className="market" id={'request-'+m.id} key={m.id}>
    <div className="market-top"><span className="tag">{m.demo?'HYPE SAMPLE':archive?'TAZ ARCHIVE':'HYPE RFQ'}</span><span className="category-tag">{categoryLabel(m.category)}</span><span className="status">{(m.status==='open'||m.status==='Open') ? Date.parse(m.closesAt)<=Date.now()?'Deadline passed':'Open' : m.status.replace(/_/g,' ')}</span></div>
    <div className="owner"><span className="avatar">{initials(m.owner)}</span><div><b>{m.owner}</b><small>Request owner</small></div></div>
    <h3>{m.title}</h3><p className="desc">{m.description}</p>
    <div className="facts"><div><small>ORIGINAL SCOPE / SIZE</small><b>{m.quantity}</b></div><div><small>{archive?'CLOSED / SCHEDULED':'REQUEST CLOSE'}</small><b><Clock3 size={13}/> {archive ? new Date(m.closesAt).toLocaleDateString() : left(m.closesAt)}</b></div></div>
    <div className="card-foot">
      <span><LockKeyhole size={13}/> {m.demo ? m.bids+' browser-only offers' : archive ? 'Read-only · TAZ' : 'HYPE · Elysium Testnet'}</span>
      {m.demo && (bids.some(b=>b.marketId===m.id) ? <span><Check size={14}/> Sample offer saved</span> : <button className="primary" disabled={Date.parse(m.closesAt)<=Date.now()} onClick={()=>{setSelected(m);setModal('bid')}}>Try offer preview <ArrowUpRight size={14}/></button>)}
    </div>
  </article>)}</div>
  {!filtered.length&&<div className="empty"><h3>{archive?'No matching historical requests':'No matching HYPE requests'}</h3><button className="quiet" onClick={()=>{setSearch('');setCategoryFilter('all');setTab('Discover')}}>Reset filters</button></div>}
  <div className="list-foot">{archive ? 'LEGACY ZCASH TESTNET' : 'LABELLED SAMPLES ARE NOT LIVE OFFERS'} <span>{filtered.length} REQUESTS</span></div>
 </section></>}
</main>
<SiteFooter featured={!isMarketplacePage} onFeedback={()=>setModal('feedback')} />
{modal&&<div className="backdrop"><section className="modal" role="dialog" aria-modal="true" aria-label={modal==='create'?'Create HYPE request':modal==='bid'?'Try a sample HYPE offer':'Feedback'}>
 <button className="close" aria-label="Close" disabled={publishing} onClick={()=>setModal(null)}><X/></button>
 {modal==='create'?<>
   <div className="eyebrow">NEW HYPE REQUEST · ELYSIUM TESTNET</div><h2>What do you need?</h2><p>Publish clear requirements and a closing time. A wallet signature verifies your account, not a payment.</p>
   <form onSubmit={create}><label>Deal category<select name="category" defaultValue="otc" required><option value="otc">OTC &amp; token deals</option><option value="dao-procurement">DAO procurement</option><option value="web3-services">Web3 services</option></select></label>
   <label>Request title<input name="title" minLength={5} maxLength={120} required placeholder="e.g. Request a private token quote"/></label>
   <label>Scope or quantity<input name="quantity" maxLength={120} required placeholder="e.g. 25,000 HYPE or one audit engagement"/></label>
   <label>Deadline<input name="closes" type="datetime-local" defaultValue={localDateTime(Date.now()+86400000)} required/></label>
   <label>Requirements<textarea name="description" minLength={10} maxLength={3000} required rows={4} placeholder="Asset, scope, or service deliverables…"/></label>
   <div className="rule"><LockKeyhole/><p><b>Testnet request only</b><br/>Publishing stores this request in the marketplace. Live offers and settlement are not available in this release.</p></div>
   <button className="primary full" disabled={publishing || walletBusy} type="submit">{publishing?'Publishing…':walletVerified?'Publish HYPE request':'Verify wallet & publish'} <ChevronRight size={15}/></button></form>
 </>:modal==='bid'?<>
   <div className="eyebrow">HYPE OFFER · SAMPLE ONLY</div><h2>Try an offer.</h2><p>{selected?.title} · {selected?.quantity}</p>
   <form onSubmit={submitBid}><label>Sample amount (HYPE)<input name="amount" type="number" min="0.00000001" step="0.00000001" required placeholder="0.0000"/></label>
   <div className="rule"><LockKeyhole/><p>This simulation stays in this page. No wallet, payment details, or funds are used.</p></div>
   <button className="primary full" type="submit">Save sample offer <ChevronRight size={15}/></button></form>
 </>:<>
   <div className="eyebrow">BETA FEEDBACK</div><h2>Tell us what you noticed.</h2><p>Share an idea or report an issue.</p>
   <form onSubmit={sendFeedback}><label>Your feedback<textarea required minLength={5} maxLength={3000} rows={5} value={feedback} onChange={e=>setFeedback(e.target.value)} placeholder="What happened, and what did you expect?"/></label><button className="primary full" type="submit">Send feedback</button></form>
   <a className="issue-link" href="https://github.com/Lordprolific/veylora-market/issues" target="_blank" rel="noreferrer">Or open a GitHub issue ↗</a>
 </>}
 </section></div>}
 {toast&&<div className="toast"><Check size={15}/>{toast}</div>}</div>
}
