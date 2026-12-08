import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createClient } from '@supabase/supabase-js'
import { ArrowUpRight, RefreshCw, ShieldCheck, Users, Wallet } from 'lucide-react'
import './owner-dashboard.css'

type Money = { count: number; hype: string }
type Metrics = {
  asOf: string
  network: { id: number; label: string }
  accounts: { verified: number; newlyVerified7d: number } | null
  vault: { block: string; balanceHype: string; deposits: Money | null; withdrawals: Money | null } | null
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

  return <main className="vey-owner">
    <a className="vey-owner-brand" href="/"><img src="/veylora-mark.svg" width="29" height="29" alt=""/> Veylora</a>
    <div className="vey-owner-title"><span><ShieldCheck size={15} aria-hidden="true"/> OWNER ACCESS · READ-ONLY</span><h1>Owner Dashboard</h1>
      <p>A view of the platform, without access to anyone’s private payments.</p></div>
    {panel.view === 'data' ? <>
      <div className="vey-owner-toolbar">
        <div><b>{panel.metrics.network.label}</b><small>Chain {panel.metrics.network.id} · Test HYPE only</small></div>
        <button className="vey-owner-button" onClick={() => void load()}><RefreshCw size={15} aria-hidden="true"/> Refresh</button>
      </div>
      <section aria-labelledby="owner-accounts"><h2 id="owner-accounts"><Users size={19} aria-hidden="true"/> Accounts</h2>
        <div className="vey-owner-grid">
          <Tile label="Wallet-verified accounts" value={panel.metrics.accounts?.verified} detail="Accounts, not unique people or current visitors."/>
          <Tile label="New verifications · last 7 days" value={panel.metrics.accounts?.newlyVerified7d} detail="Includes test accounts."/>
        </div>
      </section>
      <section aria-labelledby="owner-vault"><h2 id="owner-vault"><Wallet size={19} aria-hidden="true"/> Vault activity</h2>
        <div className="vey-owner-grid">
          <Tile label="Held in the Vault now" value={panel.metrics.vault?.balanceHype} unit="HYPE" detail="Native balance of the configured testnet Vault."/>
          <Tile label="Total deposited" value={panel.metrics.vault?.deposits?.hype} unit="HYPE" detail={panel.metrics.vault?.deposits ? `${panel.metrics.vault.deposits.count} public deposit events` : 'Deposit history not available.'}/>
          <Tile label="Total withdrawn" value={panel.metrics.vault?.withdrawals?.hype} unit="HYPE" detail={panel.metrics.vault?.withdrawals ? `${panel.metrics.vault.withdrawals.count} public withdrawal events` : 'Withdrawal history not available.'}/>
        </div>
        <p className="vey-owner-note">Totals include testing activity. {panel.metrics.vault ? `Vault data through block ${panel.metrics.vault.block}. ` : ''}No private payments or account-to-deposit links are collected here.</p>
      </section>
      <p className="vey-owner-note">Mainnet figures are not connected. Account snapshot: {new Date(panel.metrics.asOf).toLocaleString()}.</p>
    </> : <div className="vey-owner-card" aria-live="polite">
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
}

function Tile({ label, value, unit, detail }: { label: string; value?: string | number; unit?: string; detail: string }) {
  return <article className="vey-owner-card"><h3>{label}</h3><strong>{value === undefined ? 'Unavailable' : value}{value !== undefined && unit && <small> {unit}</small>}</strong><p>{detail}</p></article>
}
