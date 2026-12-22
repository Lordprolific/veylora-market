import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createClient } from '@supabase/supabase-js'
import { ArrowDownLeft, ArrowUpRight, ChevronRight, Database, LayoutGrid, LockKeyhole, RefreshCw, ShieldCheck, Users, Wallet } from 'lucide-react'
import ThemeControl from './ThemeControl'
import './owner-dashboard.css'

type Money = { count: number; amount: string }
const poolAssets = [
  { asset: 'HYPE', label: 'HYPE' },
  { asset: 'USDC', label: 'USDC' },
  { asset: 'VEYLORA', label: '$VeyLora' },
] as const
type VaultAsset = { asset: typeof poolAssets[number]['asset']; balance: string | null; deposits: Money | null; withdrawals: Money | null }
type Metrics = {
  asOf: string
  network: { id: number; label: string }
  accounts: { verified: number; newlyVerified7d: number } | null
  vault: { block: string; assets: VaultAsset[] } | null
}
type Panel =
  | { view: 'loading' | 'sign_in' | 'forbidden' | 'unavailable' | 'busy' | 'setup_verified' }
  | { view: 'setup'; pendingFactorId: string | null }
  | { view: 'mfa'; factorId: string | null }
  | { view: 'data'; metrics: Metrics }

export default function OwnerDashboard() {
  const [db] = useState(() => {
    const url = import.meta.env.VITE_SUPABASE_URL
    const key = import.meta.env.VITE_SUPABASE_ANON_KEY
    return url && key ? createClient(url, key) : null
  })
  const [panel, setPanel] = useState<Panel>({ view: 'loading' })
  const request = useRef<AbortController>()
  const [authCode, setAuthCode] = useState('')
  const [mfaError, setMfaError] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [enrollment, setEnrollment] = useState<{ factorId: string; image: string; secret: string } | null>(null)
  const authEpoch = useRef(0)
  const signedInAs = useRef<string | null>(null)
  const mfaPending = useRef(false)

  async function load() {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const current = () => !controller.signal.aborted
    setPanel({ view: 'loading' })
    if (!db) { setPanel({ view: 'unavailable' }); return }
    try {
      const { data } = await db.auth.getSession()
      if (!current()) return
      signedInAs.current = data.session?.user.id ?? null
      if (!data.session || data.session.user.is_anonymous) { setPanel({ view: 'sign_in' }); return }
      const res = await fetch('/api/owner-stats', {
        headers: { Authorization: 'Bearer ' + data.session.access_token },
        cache: 'no-store',
        signal: controller.signal,
      })
      const result = await res.json()
      if (!current()) return
      if (res.ok && result.ok) { setPanel({ view: 'data', metrics: result }); return }
      if (res.status === 401) setPanel({ view: 'sign_in' })
      else if (res.status === 403 && result.code === 'setup') setPanel({ view: 'setup', pendingFactorId: typeof result.pendingFactorId === 'string' ? result.pendingFactorId : null })
      else if (res.status === 403 && result.code === 'mfa') setPanel({ view: 'mfa', factorId: typeof result.factorId === 'string' ? result.factorId : null })
      else if (res.status === 403) setPanel({ view: result.code === 'setup_verified' ? 'setup_verified' : 'forbidden' })
      else if (res.status === 429) setPanel({ view: 'busy' })
      else setPanel({ view: 'unavailable' })
    } catch {
      if (current()) setPanel({ view: 'unavailable' })
    }
  }

  useEffect(() => {
    document.title = 'Owner Dashboard | Veylora'
    if (!db) { setPanel({ view: 'unavailable' }); return }
    let timer: number | undefined
    void load()
    const { data } = db.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return
      const nextId = session?.user.id ?? null
      if (event === 'SIGNED_IN' && nextId && nextId === signedInAs.current) return
      if (event === 'SIGNED_OUT' || nextId !== signedInAs.current) {
        signedInAs.current = nextId
        authEpoch.current++
        setEnrollment(null)
        setAuthCode('')
        setMfaError('')
      }
      request.current?.abort()
      setPanel({ view: 'loading' })
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void load(), 0)
    })
    return () => { authEpoch.current++; request.current?.abort(); window.clearTimeout(timer); data.subscription.unsubscribe() }
  }, [db])

  async function startEnrollment() {
    if (!db || panel.view !== 'setup' || mfaPending.current) return
    const epoch = authEpoch.current
    mfaPending.current = true
    setMfaError(''); setVerifying(true)
    try {
      const factors = await db.auth.mfa.listFactors()
      if (factors.error) throw factors.error
      if (factors.data.totp.some(item => item.status === 'verified')) {
        if (epoch === authEpoch.current) setMfaError('An authenticator is already enrolled. Use its code below.')
        return
      }
      const { data, error } = await db.auth.mfa.enroll({ factorType: 'totp', issuer: 'Veylora' })
      if (epoch !== authEpoch.current) return
      if (error || !data?.totp) throw new Error('Could not create authenticator')
      const svgPrefix = 'data:image/svg+xml;utf-8,'
      if (!data.totp.qr_code.startsWith(svgPrefix)) throw new Error('Unexpected authenticator QR format')
      const image = 'data:image/svg+xml,' + encodeURIComponent(data.totp.qr_code.slice(svgPrefix.length))
      setEnrollment({ factorId: data.id, image, secret: data.totp.secret })
    } catch {
      if (epoch === authEpoch.current) setMfaError('Could not start authenticator setup. Try again.')
    } finally {
      mfaPending.current = false
      setVerifying(false)
    }
  }

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!db || mfaPending.current || !/^\d{6}$/.test(authCode)) return
    mfaPending.current = true
    setMfaError(''); setVerifying(true)
    const code = authCode
    setAuthCode('')
    try {
      const pendingId = panel.view === 'setup' ? enrollment?.factorId ?? panel.pendingFactorId : panel.view === 'mfa' ? panel.factorId : undefined
      let factorId = pendingId
      if (!factorId) {
        const factors = await db.auth.mfa.listFactors()
        if (factors.error) throw factors.error
        factorId = factors.data.totp.find(item => item.status === 'verified')?.id
      }
      if (!factorId) { setMfaError('Set up an authenticator first, then enter its code here.'); return }
      const verified = await db.auth.mfa.challengeAndVerify({ factorId, code })
      if (verified.error) { setMfaError('That code could not be verified. Try a fresh code from your authenticator.'); return }
      setEnrollment(null)
      void load()
    } catch { setMfaError('Could not verify your authenticator right now.') }
    finally { mfaPending.current = false; setVerifying(false) }
  }

  const metrics = panel.view === 'data' ? panel.metrics : null
  return <div className="vey-owner">
    <aside className="vey-owner-sidebar">
      <a className="vey-owner-brand" href="/" aria-label="Veylora Home"><img src="/veylora-mark.svg" width="32" height="32" alt=""/><span>Veylora <small>MARKET</small></span></a>
      {metrics && <nav className="vey-owner-nav" aria-label="Owner dashboard sections">
        <p>Workspace</p>
        <a href="#owner-overview"><LayoutGrid size={18} aria-hidden="true"/> Overview</a>
        <a href="#owner-accounts"><Users size={18} aria-hidden="true"/> Accounts</a>
        <a href="#owner-vault"><Wallet size={18} aria-hidden="true"/> Vault</a>
        <a href="#owner-scope"><ShieldCheck size={18} aria-hidden="true"/> Data scope</a>
      </nav>}
      <div className="vey-owner-sidefoot"><ThemeControl/><a href="/vault">Open Veylora Vault <ArrowUpRight size={16} aria-hidden="true"/></a></div>
    </aside>
    <main className="vey-owner-main">
      <div className="vey-owner-top"><p>Workspace <ChevronRight size={13} aria-hidden="true"/> Owner</p><span><LockKeyhole size={14} aria-hidden="true"/> Owner only</span></div>
      <div className="vey-owner-heading" id="owner-overview">
        <div><div className="vey-owner-kicker"><span aria-hidden="true"/> Read-only workspace</div><h1>Owner Dashboard</h1><p>Account and Vault metrics, without access to private payments.</p></div>
        {metrics && <button className="vey-owner-button" onClick={() => void load()}><RefreshCw size={16} aria-hidden="true"/> Refresh data</button>}
      </div>
      {metrics ? <>
        <div className="vey-owner-hero">
          <div className="vey-owner-hero-top"><span><Wallet size={18} aria-hidden="true"/> VAULT OVERVIEW</span><strong>{metrics.network.label}</strong></div>
          <h2>Shared Vault pool</h2>
          <div className="vey-owner-pool-balances">
            {poolAssets.map(({ asset, label }) => {
              const balance = metrics.vault?.assets?.find(row => row.asset === asset)?.balance
              return <div key={asset} className="vey-owner-pool-asset">
                <span>{label}{asset === 'USDC' && <small> · bridged</small>}</span>
                <strong>{balance == null ? 'Unavailable' : formatVaultAmount(balance)}</strong>
              </div>
            })}
          </div>
          <p>{metrics.vault ? `Confirmed at block ${Number(metrics.vault.block).toLocaleString()} · Covers the whole shared pool, not just VeyLora.` : 'The confirmed mainnet Vault balances are temporarily unavailable.'}</p>
        </div>
        <div className="vey-owner-columns">
          <section className="vey-owner-section" id="owner-accounts" aria-labelledby="owner-accounts-title">
            <div className="vey-owner-section-head"><span><Users size={19} aria-hidden="true"/></span><div><h2 id="owner-accounts-title">Accounts</h2><p>Wallet verification across the platform</p></div></div>
            <div className="vey-owner-rows">
              <Metric label="Wallet-verified accounts" value={metrics.accounts?.verified} detail="Accounts, not unique people or active visitors"/>
              <Metric label="New verifications" value={metrics.accounts?.newlyVerified7d} detail="Last 7 days · includes test accounts"/>
            </div>
          </section>
          <section className="vey-owner-section" id="owner-vault" aria-labelledby="owner-vault-title">
            <div className="vey-owner-section-head"><span><Wallet size={19} aria-hidden="true"/></span><div><h2 id="owner-vault-title">Vault activity</h2><p>Public deposits and withdrawals across the shared pool</p></div></div>
            <div className="vey-owner-rows">
              {poolAssets.map(({ asset, label }) => {
                const row = metrics.vault?.assets?.find(item => item.asset === asset)
                const deposits = row?.deposits
                const withdrawals = row?.withdrawals
                return <div key={asset} role="group" aria-label={label + ' Vault activity'} className="vey-owner-activity-asset">
                  <div className="vey-owner-asset-label">{label}</div>
                  <Metric icon="deposit" label="Total deposited" value={deposits ? formatVaultAmount(deposits.amount) : undefined} unit={label} detail={deposits ? eventCount(deposits.count, 'deposit') : 'Deposit history not available'}/>
                  <Metric icon="withdraw" label="Total withdrawn" value={withdrawals ? formatVaultAmount(withdrawals.amount) : undefined} unit={label} detail={withdrawals ? eventCount(withdrawals.count, 'withdrawal') : 'Withdrawal history not available'}/>
                </div>
              })}
            </div>
          </section>
        </div>
        <section className="vey-owner-section vey-owner-scope" id="owner-scope" aria-labelledby="owner-scope-title">
          <div className="vey-owner-section-head"><span><ShieldCheck size={19} aria-hidden="true"/></span><div><h2 id="owner-scope-title">Data scope</h2><p>Aggregate figures only</p></div></div>
          <div className="vey-owner-scope-copy"><p>No private payments, individual balances or links between accounts and deposits are shown here.</p><p>One shared Elysium Mainnet Vault · Chain {metrics.network.id}. Pool totals include other apps and are separate from VeyLora account counts.</p></div>
          <div className="vey-owner-meta"><Database size={15} aria-hidden="true"/> Account snapshot <time dateTime={metrics.asOf}>{new Date(metrics.asOf).toLocaleString()}</time></div>
        </section>
      </> : <div className="vey-owner-card" aria-live="polite">
        <div className="vey-owner-card-icon"><ShieldCheck size={22} aria-hidden="true"/></div>
      {panel.view === 'loading' && <p>Checking owner access…</p>}
      {panel.view === 'sign_in' && <><h2>Owner sign-in required</h2><p>Sign into your authorised Veylora account, then return to this page.</p><a className="vey-owner-button" href="/vault">Open Veylora sign-in <ArrowUpRight size={15} aria-hidden="true"/></a></>}
      {panel.view === 'forbidden' && <><h2>Access restricted</h2><p>This account isn’t authorised to view owner metrics.</p></>}
      {panel.view === 'setup_verified' && <><h2>Authenticator verified</h2><p>Setup is complete. Owner metrics stay locked until access is approved.</p></>}
      {(panel.view === 'mfa' || panel.view === 'setup') && <><h2>{panel.view === 'setup' ? 'Set up your authenticator' : 'Verify your authenticator'}</h2>
        {panel.view === 'setup' && !enrollment && <>{panel.pendingFactorId ? <p>Finish setup with a fresh code from the Veylora entry in your authenticator. You do not need to scan a new QR code.</p> : <><p>Already set up? Verify your authenticator below.</p><button type="button" className="vey-owner-button" disabled={verifying} onClick={() => void startEnrollment()}>Set up an authenticator</button></>}</>}
        {panel.view === 'setup' && enrollment && <><p>Scan this QR code in your authenticator. Do not share it.</p><img src={enrollment.image} width={176} height={176} alt="Authenticator setup QR code"/><details><summary>Using this phone? Enter the setup key manually</summary><code style={{overflowWrap:'anywhere'}}>{enrollment.secret}</code></details></>}
        <form onSubmit={event => void unlock(event)}>
        <label>Authenticator code<input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={authCode} onChange={e => setAuthCode(e.target.value.replace(/\D/g, ''))} required /></label>
        <button className="vey-owner-button" disabled={verifying || authCode.length !== 6}>{verifying ? 'Verifying…' : panel.view === 'setup' ? 'Verify authenticator' : 'Unlock dashboard'}</button>
        {mfaError && <p role="alert">{mfaError}</p>}
      </form></>}
      {panel.view === 'unavailable' && <><h2>Owner Dashboard unavailable</h2><p>Owner access must be enabled before metrics are displayed.</p></>}
      {panel.view === 'busy' && <><h2>Refresh limit reached</h2><p>Wait a minute, then refresh the page.</p></>}
      </div>}
    </main>
  </div>
}

function formatVaultAmount(value: string) {
  const [whole, fraction] = value.split('.')
  const grouped = BigInt(whole).toLocaleString()
  const separator = (1.1).toLocaleString().replace(/\p{Number}/gu, '')
  return fraction ? grouped + separator + fraction : grouped
}

function eventCount(count: number, kind: 'deposit' | 'withdrawal') {
  return `${count.toLocaleString()} public ${kind} ${count === 1 ? 'event' : 'events'}`
}

function Metric({ label, value, unit, detail, icon }: { label: string; value?: string | number; unit?: string; detail: string; icon?: 'deposit' | 'withdraw' }) {
  return <div className="vey-owner-row">
    <div>
      <h3>{icon === 'deposit' && <ArrowDownLeft size={16} aria-hidden="true"/>}{icon === 'withdraw' && <ArrowUpRight size={16} aria-hidden="true"/>}{label}</h3>
      <p>{detail}</p>
    </div>
    <div className="vey-owner-value"><strong>{typeof value === 'number' ? value.toLocaleString() : value ?? 'Unavailable'}</strong>{value !== undefined && unit && <span>{unit}</span>}</div>
  </div>
}
