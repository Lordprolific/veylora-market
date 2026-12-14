import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react'
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import { connectElysiumMarket, linkedElysiumWallet, preferredMarketWallet, readMarketWallet, watchMarketWallets, type Provider } from './lib/elysium-market-auth'
import { Check, ChevronRight, LockKeyhole, X } from 'lucide-react'
import './styles.css'
import SitePage from './SitePage'
import Dashboard from './Dashboard'
import Homepage from './Homepage'
import LaunchCountdown from './LaunchCountdown'
import SiteFooter from './SiteFooter'

import OtcDesk, { QuoteTicket } from './OtcDesk'
import { categoryLabels, parseQuoteDraft, type DealCategory, type Market } from './lib/otc-terms'

declare const __VEY_MARKET_PREVIEW__: boolean
const readOnlyPreview = !__VEY_MARKET_PREVIEW__ || import.meta.env.VITE_SUPABASE_URL !== 'https://qslnhdirvwkeqwztptmp.supabase.co'
const OwnerDashboard = lazy(() => import('./OwnerDashboard'))

const categoryLabel=(category:string)=>categoryLabels[category as DealCategory]??categoryLabels.otc
const demos:Market[] = [
 {id:'demo-1',title:'Request a private token quote',description:'Compare private offers for a token transaction. Define the asset, target size, acceptable price range and settlement terms.',quantity:'25,000 HYPE · illustrative',currency:'HYPE',closesAt:new Date(Date.now()+19*3600000).toISOString(),owner:'James',demo:true,status:'Open',bids:3,category:'otc'},
 {id:'demo-2',title:'Source a smart contract security review',description:'A protocol is seeking audit providers. Scope, methodology, delivery window and relevant experience should be assessed by the buyer.',quantity:'One audit engagement',currency:'HYPE',closesAt:new Date(Date.now()+31*3600000).toISOString(),owner:'Oliver',demo:true,status:'Open',bids:2,category:'web3-services'},
 {id:'demo-3',title:'DAO infrastructure procurement',description:'A DAO is comparing providers for infrastructure support. Suppliers should describe scope, service levels, delivery plan and total cost.',quantity:'One service contract',currency:'HYPE',closesAt:new Date(Date.now()+42*3600000).toISOString(),owner:'Oliver',demo:true,status:'Open',bids:0,category:'dao-procurement'}
]
function localDateTime(value: number) {
 const date = new Date(value)
 return new Date(value - date.getTimezoneOffset()*60000).toISOString().slice(0,16)
}
function readSelectedId() {
 const id = location.hash.startsWith('#request-') ? location.hash.slice(9) : ''
 return /^[0-9a-f-]{36}$/i.test(id) ? id : ''
}
export default function App() {
 const route = window.location.pathname.replace(/\/$/, '') || '/'
 if (route === '/owner') return <Suspense fallback={null}><OwnerDashboard /></Suspense>
 if (route === '/dashboard' || route === '/vault' || route === '/usdc/vault' || route === '/invoice' || route === '/usdc/invoice') return <><Dashboard /><SiteFooter /></>
 if (route !== '/' && route !== '/index.html' && route !== '/explore' && route !== '/marketplace') return <div className="shell site-shell"><SitePage /></div>
 return <MarketApp isMarketplacePage={route === '/marketplace'} />
}

function MarketApp({ isMarketplacePage }: { isMarketplacePage: boolean }) {
 const [db] = useState<SupabaseClient | null>(() => {
  const url = import.meta.env.VITE_SUPABASE_URL, key = import.meta.env.VITE_SUPABASE_ANON_KEY
  return url && key ? createClient(url, key, readOnlyPreview ? { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } : undefined) : null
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
 const [markets, setMarkets] = useState<Market[]>(() => demos)
 const [modal, setModal] = useState<'create' | 'bid' | 'feedback' | null>(null)
 const [selected, setSelected] = useState<Market | null>(null)
 const [toast, setToast] = useState('')
 const [feedback, setFeedback] = useState('')
 const [refreshing, setRefreshing] = useState(false)
 const [selectedId, setSelectedId] = useState(readSelectedId)
 const [createCategory, setCreateCategory] = useState<DealCategory>('otc')
 const [loadError, setLoadError] = useState('')

 function selectRequest(id: string) {
  setSelectedId(id)
  const hash = id ? '#request-' + id : ''
  if (location.hash !== hash) history.pushState(null, '', location.pathname + location.search + hash)
 }
 function openCreate(category: DealCategory) { setToast(''); setCreateCategory(category); setModal('create') }
 useEffect(() => {
  if (!isMarketplacePage) return
  const sync = () => setSelectedId(readSelectedId())
  window.addEventListener('hashchange', sync); window.addEventListener('popstate', sync)
  return () => { window.removeEventListener('hashchange', sync); window.removeEventListener('popstate', sync) }
 }, [isMarketplacePage])
 const walletVerified = Boolean(linkedAddress && linkedAddress === walletAddress)

 function notify(message: string) {
  setToast(message)
  window.clearTimeout(notifyTimer.current)
  notifyTimer.current = window.setTimeout(() => setToast(''), 5500)
 }
 useEffect(() => () => window.clearTimeout(notifyTimer.current), [])
 useEffect(() => {
  if (!isMarketplacePage) return
  const params = new URLSearchParams(location.search)
  if (params.get('action') === 'create') openCreate('otc')
  else if (params.get('sample') === 'offer') { setSelected(demos[0]); setModal('bid') }
 }, [isMarketplacePage])

 useEffect(() => {
  if (!db || readOnlyPreview) return
  let live = true
  async function fromSession(session: Session | null) {
   if (!live) return
   const seq = ++authGeneration.current
   setUserId(session?.user.id ?? null)
   if (!session || !isMarketplacePage) { setLinkedAddress(null); return }
   const address = await linkedElysiumWallet(session.access_token).catch(() => null)
   if (live && seq === authGeneration.current) setLinkedAddress(address)
  }
  const { data } = db.auth.onAuthStateChange((_event, session) => { void fromSession(session) })
  return () => { live = false; data.subscription.unsubscribe() }
 }, [db, isMarketplacePage])

 useEffect(() => {
  if (!isMarketplacePage || readOnlyPreview) return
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
 }, [isMarketplacePage])

 async function connectWallet() {
  if (readOnlyPreview) return
  if (!db) { notify('Marketplace account services are not configured.'); return }
  if (connectInProgress.current) return
  connectInProgress.current = true
  setWalletBusy(true)
  try {
   const verified = await connectElysiumMarket(db, selectedProvider.current)
   authGeneration.current++
   setUserId(verified.session.user.id); setWalletAddress(verified.address); setLinkedAddress(verified.address)
   notify('Elysium Mainnet wallet verified. You can now publish HYPE requests.')
   return verified
  } catch (error) {
   notify(error instanceof Error ? error.message : 'Could not verify your Elysium wallet.')
  } finally { connectInProgress.current = false; setWalletBusy(false) }
 }

 async function refreshMarkets(showToast = true) {
  if (!db) { setLoadError('Marketplace data is not configured for this environment.'); return }
  const generation = ++readGeneration.current
  setRefreshing(true)
  try {
   const currency = 'HYPE'
   const activeId = isMarketplacePage ? readSelectedId() : ''
   const findMarkets = () => db.from('mainnet_preview_markets').select('id,title,description,quantity,category,currency,closes_at,owner_id,status,created_at').eq('currency', currency).eq('is_demo', false)
   const rows = await findMarkets().order('created_at', { ascending: false }).limit(100)
   if (rows.error) throw rows.error
   const data = rows.data ?? []
   if (activeId && !data.some(row => row.id === activeId)) {
    const direct = await findMarkets().eq('id', activeId).limit(1)
    if (direct.error) throw direct.error
    data.push(...(direct.data ?? []))
   }
   if (generation !== readGeneration.current) return
   const live: Market[] = data.map(m => ({
    id: m.id, title: m.title, description: m.description, quantity: m.quantity, currency: m.currency,
    closesAt: m.closes_at, owner: m.owner_id === userId ? 'You' : 'Member', demo: false,
    status: m.status, bids: 0, category: (m.category || 'otc') as DealCategory, createdAt: m.created_at,
   }))
   setLoadError('')
   setMarkets(isMarketplacePage ? live : live.concat(demos))
   if (showToast) notify(live.length ? 'Loaded ' + live.length + ' ' + currency + ' request(s).' : 'No ' + currency + ' requests found.')
  } catch {
   if (generation === readGeneration.current) setLoadError('Could not refresh requests. Previously loaded rows may be stale.')
  } finally {
   if (generation === readGeneration.current) setRefreshing(false)
  }
 }
 useEffect(() => { void refreshMarkets(false); return () => { readGeneration.current++ } }, [db, userId])

 async function create(event: FormEvent<HTMLFormElement>) {
  event.preventDefault()
  if (readOnlyPreview || writeInProgress.current) return
  if (!db) { notify('Marketplace account services are not configured.'); return }
  let draft: ReturnType<typeof parseQuoteDraft>
  try { draft = parseQuoteDraft(new FormData(event.currentTarget)) }
  catch (failure) { notify(failure instanceof Error ? failure.message : 'Check the request terms.'); return }
  const { title, description, quantity, category, closesAt } = draft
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
   const saved = await db.from('mainnet_preview_markets').insert({
    owner_id: session.user.id, title, description, quantity, category, closes_at: closesAt,
    currency: 'HYPE', status: 'open', is_demo: false, tie_break_rule: 'earliest_valid_bid',
   }).select('id,created_at').single()
   if (saved.error || !saved.data?.id) throw new Error('The database did not save the request. Check your verified account and try again.')
   const inserted: Market = { id: saved.data.id, title, description, quantity, category, closesAt,
    currency: 'HYPE', status: 'open', owner: 'You', demo: false, bids: 0, createdAt: saved.data.created_at }
   setMarkets(current => [inserted, ...current.filter(m => m.id !== inserted.id)])
   setModal(null); selectRequest(inserted.id)
   notify('HYPE request published. No payment or token transfer was made.')
  } catch (error) {
   notify(error instanceof Error ? error.message : 'Could not publish your HYPE request.')
  } finally { writeInProgress.current = false; setPublishing(false) }
 }

 function submitBid(event: FormEvent) {
  event.preventDefault()
  if (!selected?.demo) return
  const f = new FormData(event.currentTarget as HTMLFormElement), amount = Number(f.get('amount'))
  if (!Number.isFinite(amount) || amount <= 0 || Date.parse(selected.closesAt) <= Date.now()) {
   notify('Enter a positive sample amount for an open request.'); return
  }
  setMarkets(current => current.map(m => m.id === selected.id ? { ...m, bids: m.bids + 1 } : m))
  setModal(null)
  notify('Sample offer saved in this page only. Nothing was sent to the network.')
 }

 async function sendFeedback(event: FormEvent) {
  event.preventDefault()
  if (readOnlyPreview) return
  if (!db || !userId) { notify('Connect a marketplace account or use GitHub Issues for tracked feedback.'); return }
  const result = await db.from('mainnet_preview_feedback').insert({ user_id: userId, category: 'idea', message: feedback })
  if (result.error) { notify('Could not save feedback. Use GitHub Issues instead.'); return }
  setFeedback(''); setModal(null); notify('Feedback saved.')
 }
 return <div className={isMarketplacePage ? 'otc-site' : 'shell editorial-shell'}>
 {isMarketplacePage
  ? <OtcDesk markets={markets.filter(row => !row.demo && row.currency === 'HYPE')} selectedId={selectedId}
    isRefreshing={refreshing} loadError={loadError} readOnly={readOnlyPreview} walletVerified={walletVerified} walletBusy={walletBusy} hasSession={Boolean(userId)}
    onRefresh={() => void refreshMarkets()} onConnect={() => void connectWallet()} onSelect={selectRequest} onCreate={openCreate}/>
  : <><div className="mercury-gradient" aria-hidden="true"><span/><span/><span/><span/></div>
    <header className="vey-launch-header"><a className="brand" href="/"><span className="mark"><img src="/veylora-mark.svg" alt=""/></span><span><b>VEYLORA</b><small>ELYSIUM MAINNET</small></span></a><nav className="editorial-nav"><a href="/how-it-works">How it works</a><a href="#requests">Open requests</a><a href="/dashboard">Dashboard</a></nav><LaunchCountdown /></header>
    <main><Homepage markets={markets} categoryLabel={category => category === 'otc' ? 'OTC & token deals' : categoryLabel(category)}/></main></>}
 <SiteFooter featured={!isMarketplacePage} onFeedback={readOnlyPreview ? undefined : () => setModal('feedback')}/>
 {modal === 'create' && <QuoteTicket initialCategory={createCategory} deadline={localDateTime(Date.now()+86400000)} busy={publishing || walletBusy} verified={walletVerified} readOnly={readOnlyPreview}
   message={toast} onClose={() => setModal(null)} onSubmit={create}/>}
{modal && modal !== 'create' && <div className="backdrop"><section className="modal" role="dialog" aria-modal="true" aria-label={modal==='bid'?'Try a sample HYPE offer':'Feedback'}>
 <button className="close" aria-label="Close" disabled={publishing} onClick={()=>setModal(null)}><X/></button>
 {modal==='bid'?<>
   <div className="eyebrow">HYPE OFFER · SAMPLE ONLY</div><h2>Try an offer</h2><p>{selected?.title} · {selected?.quantity}</p>
   <form onSubmit={submitBid}><label>Sample amount (HYPE)<input name="amount" type="number" min="0.00000001" step="0.00000001" required placeholder="0.0000"/></label>
   <div className="rule"><LockKeyhole/><p>This simulation stays in this page. No wallet, payment details, or funds are used.</p></div>
   <button className="primary full" type="submit">Save sample offer <ChevronRight size={15}/></button></form>
 </>:<>
   <div className="eyebrow">BETA FEEDBACK</div><h2>Tell us what you noticed</h2><p>Share an idea or report an issue.</p>
   <form onSubmit={sendFeedback}><label>Your feedback<textarea required minLength={5} maxLength={3000} rows={5} value={feedback} onChange={e=>setFeedback(e.target.value)} placeholder="What happened, and what did you expect?"/></label><button className="primary full" type="submit">Send feedback</button></form>
   <a className="issue-link" href="https://github.com/Lordprolific/veylora-market/issues" target="_blank" rel="noreferrer">Or open a GitHub issue ↗</a>
 </>}
 </section></div>}
 {toast && modal !== 'create' && <div className="toast" role="status"><Check size={15}/>{toast}</div>}</div>
}
