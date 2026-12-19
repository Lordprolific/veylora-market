import LaunchCountdown from './LaunchCountdown'
import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { ArrowDownLeft, ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronRight, Clock3, LockKeyhole, Plus, RefreshCw, Search, X } from 'lucide-react'
import { categoryLabels, readQuoteTerms, requestState, type DealCategory, type Market } from './lib/otc-terms'
import './otc-desk.css'

const sections = [['all', 'All requests'], ['otc', 'OTC'], ['dao-procurement', 'DAO procurement'], ['web3-services', 'Web3 services']] as const
type Segment = typeof sections[number][0]
const formatTime = (value: string) => Number.isFinite(Date.parse(value))
  ? new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(Date.parse(value)) : 'Not specified'
const relativeTime = (value: string, now: number) => {
  const minutes = Math.ceil((Date.parse(value) - now) / 60_000)
  return minutes < 60 ? minutes + 'm left' : minutes < 1440 ? Math.ceil(minutes / 60) + 'h left' : Math.ceil(minutes / 1440) + 'd left'
}
const shortRef = (id: string) => 'RFQ–' + id.slice(0, 8).toUpperCase()

type DeskProps = {
  markets: Market[]; selectedId: string; isRefreshing: boolean; loadError: string;
  walletVerified: boolean; walletBusy: boolean; hasSession: boolean; readOnly: boolean;
  onRefresh: () => void; onConnect: () => void; onSelect: (id: string) => void; onCreate: (category: DealCategory) => void;
}

function Side({ row }: { row: Market }) {
  const terms = readQuoteTerms(row)
  if (terms?.kind !== 'otc') return <span className="otc-muted">{row.category === 'otc' ? 'Not set' : 'Brief'}</span>
  return <span className={'otc-side otc-' + terms.side}>{terms.side === 'buy' ? <ArrowDownLeft size={13}/> : <ArrowUpRight size={13}/>} {terms.side === 'buy' ? 'Buy' : 'Sell'}</span>
}

export default function OtcDesk({ markets, selectedId, isRefreshing, loadError, walletVerified, walletBusy, hasSession, readOnly, onRefresh, onConnect, onSelect, onCreate }: DeskProps) {
  const [segment, setSegment] = useState<Segment>('all')
  const [mine, setMine] = useState(false)
  const [openOnly, setOpenOnly] = useState(false)
  const [query, setQuery] = useState(() => new URLSearchParams(location.search).get('search') ?? '')
  const [now, setNow] = useState(Date.now)
  const detailHeading = useRef<HTMLHeadingElement>(null)
  const dialogFocus = useRef(false)
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 20_000); return () => window.clearInterval(timer) }, [])
  const selected = markets.find(row => row.id === selectedId)
  useEffect(() => {
    if (selectedId && dialogFocus.current && selected) { detailHeading.current?.focus(); dialogFocus.current = false }
  }, [selected, selectedId])
  const needle = query.trim().toLowerCase()
  const rows = markets.filter(row => (!mine || row.owner === 'You') && (segment === 'all' || segment === row.category) &&
    (!openOnly || requestState(row, now) === 'Open') &&
    (!needle || [row.title, row.quantity, shortRef(row.id), categoryLabels[row.category]].some(s => s?.toLowerCase().includes(needle))))
  const choose = (id: string) => { if (id === selectedId) { detailHeading.current?.focus(); return } dialogFocus.current = true; onSelect(id) }
  const close = () => {
    onSelect('')
    requestAnimationFrame(() => (document.getElementById('desk-row-' + selectedId) ?? document.getElementById('desk-board-title'))?.focus())
  }
  return <div className="otc-page">
    <div className="otc-mast">
      <div className="otc-brandline">
        <a className="otc-brand" href="/" aria-label="Veylora home"><img src="/veylora-mark.svg" alt="" width={24} height={24}/> VEYLORA</a>
        <span className="otc-mast-divider"/><a className="otc-workspace" href="/marketplace">OTC Desk</a>
      </div>
      <div className="otc-mast-actions">
        <a href="/dashboard" className="otc-dashboard-link">Dashboard <ArrowUpRight size={13}/></a>
        {!readOnly && <button className="otc-control otc-wallet" type="button" onClick={onConnect} disabled={walletBusy || walletVerified}>
          <span className={'otc-dot' + (walletVerified ? ' verified' : '')}/>{walletBusy ? 'Connecting…' : walletVerified ? 'Wallet verified' : 'Connect wallet'}
        </button>}
        <LaunchCountdown compact />
      </div>
    </div>
    <main className="otc-main">
      <div className="otc-intro">
        <div><div className="otc-kicker"><i className="otc-dot"/> {readOnly ? 'READ ONLY' : 'ELYSIUM MAINNET'}</div><h1>Request board</h1></div>
        <button className="otc-create" type="button" onClick={() => onCreate(segment === 'all' ? 'otc' : segment)}><Plus size={17}/> Request a quote</button>
      </div>
      <div className="otc-viewbar" aria-label="Request view">
        <button type="button" aria-pressed={!mine} onClick={() => { setMine(false); onSelect('') }}>Market board</button>
        <button type="button" aria-pressed={mine} onClick={() => { setMine(true); onSelect('') }}>My desk</button>
        <button className="otc-icon" type="button" disabled={isRefreshing} onClick={onRefresh} aria-label="Refresh requests"><RefreshCw size={17}/></button>
      </div>
      <div className={'otc-grid' + (selectedId ? ' otc-room-open' : '')}>
        <section className="otc-board" aria-labelledby="desk-board-title">
          <h2 id="desk-board-title" className="otc-sr" tabIndex={-1}>{mine ? 'My requests' : 'Quote requests'}</h2>
          <div className="otc-filters">
            <label className="otc-search"><Search size={17}/><input type="search" aria-label="Search requests" placeholder="Search by asset or request ID" value={query} onChange={e => setQuery(e.target.value)}/></label>
            <div className="otc-segments" role="group" aria-label="Categories">{sections.map(([id, label], index) =>
              <button type="button" key={id} aria-label={label} aria-pressed={segment === id} onClick={() => setSegment(id)}>
                <span>{label}</span><span>{['All', 'OTC', 'DAO', 'Web3'][index]}</span>
              </button>)}</div>
            <div className="otc-filter-line">
              <span aria-live="polite">{isRefreshing ? 'Loading' : loadError ? 'Unavailable' : rows.length + (rows.length === 1 ? ' request' : ' requests')}</span>
              <label className="otc-open-only">Open only<input type="checkbox" checked={openOnly} onChange={e => setOpenOnly(e.target.checked)}/></label>
              {mine && hasSession && <a className="otc-mini-link" href="/dashboard#deals">Deal history <ArrowUpRight size={13}/></a>}
            </div>
          </div>
          {loadError && <div className="otc-warning" role="status">{loadError}</div>}
          {mine && readOnly ? <div className="otc-empty"><LockKeyhole size={20}/><h3>My Desk is read-only</h3><p>Wallet sign-in is disabled. You can still browse the request board and review both request forms.</p></div>
            : mine && !hasSession ? <div className="otc-empty"><LockKeyhole size={20}/><h3>Connect to open your desk</h3><p>See requests created with your wallet-linked Veylora account.</p><button type="button" className="otc-control" onClick={onConnect} disabled={walletBusy}>Connect wallet</button></div>
            : rows.length ? <div className="otc-table-wrap"><table className="otc-table"><caption className="otc-sr">Elysium Mainnet requests</caption>
              <thead><tr><th scope="col">Request / asset</th><th scope="col">Side</th><th scope="col">Size / scope</th><th scope="col">Deadline</th><th scope="col">Status</th></tr></thead>
              <tbody>{rows.map(row => {
                const terms = readQuoteTerms(row), status = requestState(row, now)
                return <tr key={row.id} data-selected={selectedId === row.id}>
                  <th scope="row"><button type="button" id={'desk-row-' + row.id} aria-expanded={selectedId === row.id} aria-controls={selectedId === row.id ? 'otc-deal-room' : undefined} onClick={() => choose(row.id)}><strong>{terms?.kind === 'otc' ? terms.asset + ' / ' + terms.quoteAsset : row.title}</strong><small>{categoryLabels[row.category] ?? 'Request'} <span>·</span> {shortRef(row.id)}</small><ChevronRight className="otc-row-arrow" size={17}/></button></th>
                  <td data-label="Side"><Side row={row}/></td>
                  <td data-label={row.category === 'otc' ? 'Size' : 'Scope'} className="otc-quantity">{row.quantity}</td>
                  <td data-label="Deadline"><span className="otc-deadline">{formatTime(row.closesAt)}</span>{status === 'Open' && <small className="otc-timeleft">{relativeTime(row.closesAt, now)}</small>}</td>
                  <td data-label="Status"><span className={'otc-status' + (status === 'Open' ? ' is-open' : '')}><span className="otc-dot"/>{status}</span></td>
                </tr>
              })}</tbody>
            </table></div> : <div className="otc-empty"><Search size={19}/><h3>{isRefreshing ? 'Loading requests' : loadError ? 'Requests could not be loaded' : 'No matching requests'}</h3>
              <p>{isRefreshing ? 'Checking the mainnet marketplace.' : loadError ? 'Try refreshing the board.' : needle || openOnly || segment !== 'all' ? 'Clear the filters to see more results.' : 'A new request will appear here after it’s published.'}</p>
              {(needle || openOnly || segment !== 'all') && <button className="otc-control" type="button" onClick={() => { setQuery(''); setOpenOnly(false); setSegment('all') }}>Clear filters</button>}
            </div>}
        </section>
        <aside id="otc-deal-room" className="otc-room" aria-label="Deal room">
          {selected ? <DealRoom row={selected} now={now} onClose={close} titleRef={detailHeading}/>
            : selectedId ? <><button type="button" className="otc-back" onClick={close}><ArrowLeft size={16}/> Back to board</button><div className="otc-idle"><h2>{isRefreshing ? 'Loading request' : 'Request unavailable'}</h2><p>{isRefreshing ? 'Checking the deal terms.' : 'This request is no longer available on the board.'}</p></div></>
            : <div className="otc-idle"><span className="otc-idle-icon"><ArrowRight size={20}/></span><div className="otc-kicker">DEAL ROOM</div><h2>Open a request</h2><p>Select a request to review its terms and deadline.</p></div>}
        </aside>
      </div>
      <div className="otc-bottom"><LockKeyhole size={13}/> <span>No trades or payments are executed on this board.</span><a href="/usdc/vault#vault-funds">Proof of funds <ArrowUpRight size={13}/></a></div>
    </main>
  </div>
}

function DealRoom({ row, now, onClose, titleRef }: { row: Market; now: number; onClose: () => void; titleRef: RefObject<HTMLHeadingElement> }) {
  const terms = readQuoteTerms(row)
  const state = requestState(row, now)
  return <div className="otc-room-inner">
    <div className="otc-room-top"><button type="button" className="otc-back" onClick={onClose}><ArrowLeft size={16}/> Back to board</button><span className="otc-kicker">{shortRef(row.id)}</span><button type="button" className="otc-icon otc-room-close" aria-label="Close deal room" onClick={onClose}><X size={16}/></button></div>
    <div className="otc-room-header"><span className="otc-kicker">{categoryLabels[row.category]} / {state}</span><h2 ref={titleRef} tabIndex={-1}>{row.title}</h2></div>
    <dl className="otc-facts">
      {terms?.kind === 'otc' && <><div><dt>Direction</dt><dd><Side row={row}/></dd></div><div><dt>Quote asset</dt><dd>{terms.quoteAsset}</dd></div></>}
      <div><dt>{row.category === 'otc' ? 'Requested size' : 'Scope'}</dt><dd>{row.quantity}</dd></div><div><dt>Deadline (your time)</dt><dd>{formatTime(row.closesAt)}</dd></div>
    </dl>
    <div className="otc-terms">
      {terms?.kind === 'brief' && <><h3>Deliverables</h3><p>{terms.deliverables}</p><h3>Evaluation criteria</h3><p>{terms.criteria}</p></>}
      {(!terms || terms.notes) && <><h3>{terms ? 'Notes' : 'Published terms'}</h3><p>{terms ? terms.notes : row.description}</p></>}
    </div>
    <div className="otc-visibility"><LockKeyhole size={16}/><div><strong>Visible on the mainnet marketplace</strong><p>These terms are public. This view does not collect private messages or quotes.</p></div></div>
    <div className="otc-lifecycle"><div className="otc-kicker">DEAL PROGRESS</div><ol><li><Check size={14}/> Request published</li><li><Clock3 size={14}/> Live quotes unavailable</li><li><LockKeyhole size={14}/> Settlement unavailable</li></ol></div>
  </div>
}

export function QuoteTicket({ initialCategory, deadline, busy, verified, readOnly, message, onClose, onSubmit }: {
  initialCategory: DealCategory; deadline: string; busy: boolean; verified: boolean; readOnly: boolean; message: string; onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [category, setCategory] = useState<DealCategory>(initialCategory)
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => { dialog?.close() } }, [])
  return <dialog ref={ref} className="otc-ticket" aria-labelledby="otc-ticket-title" onCancel={e => { e.preventDefault(); if (!busy) onClose() }}>
    <div className="otc-ticket-head"><div><div className="otc-kicker">ELYSIUM MAINNET / NEW REQUEST</div><h2 id="otc-ticket-title">Request a quote</h2></div><button className="otc-icon" type="button" aria-label="Close" onClick={onClose} disabled={busy}><X size={18}/></button></div>
    <form onSubmit={onSubmit}>
      <label>Deal category<select name="category" value={category} onChange={e => setCategory(e.target.value as DealCategory)}>{sections.slice(1).map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <div key={category} className="otc-ticket-fields">{category === 'otc' ? <>
        <div className="otc-pair"><label>Direction<select name="side" defaultValue="buy"><option value="buy">Buy HYPE</option><option value="sell">Sell HYPE</option></select></label>
          <label>Size in HYPE<input name="size" inputMode="decimal" placeholder="0.00" maxLength={23} required/></label></div>
        <label>Quote asset<input name="quoteAsset" defaultValue="USDC" maxLength={12} required autoCapitalize="characters"/></label>
      </> : <>
        <label>Request title<input name="title" minLength={5} maxLength={96} required placeholder="e.g. Audit a DAO treasury contract"/></label>
        <label>Scope<input name="scope" maxLength={96} required placeholder="e.g. One contract and a remediation review"/></label>
        <label>Deliverables<textarea name="deliverables" minLength={10} maxLength={540} rows={2} required/></label>
        <label>Evaluation criteria<textarea name="criteria" minLength={5} maxLength={540} rows={2} required/></label>
      </>}</div>
      <label>Deadline (your time)<input name="deadline" type="datetime-local" defaultValue={deadline} required/></label>
      <label>Public notes <small>Optional</small><textarea name="notes" rows={2} maxLength={1200} placeholder="Only include terms you want published."/></label>
      <div className="otc-visibility"><LockKeyhole size={16}/><div><strong>Public request, no payment</strong><p>All fields above are visible on the marketplace. Do not include private information. A wallet signature verifies your account; it does not send HYPE.</p></div></div>
      {message && <p className="otc-warning" role="status">{message}</p>}
      <button type="submit" className="otc-create" disabled={busy || readOnly}>{readOnly ? 'Publishing disabled' : busy ? 'Publishing…' : verified ? 'Publish mainnet request' : 'Verify wallet & publish'} <ChevronRight size={16}/></button>
    </form>
  </dialog>
}
