import { useEffect, useId, useRef, useState } from 'react'
import { ArrowUpRight, ChevronDown, Timer } from 'lucide-react'
import { formatLaunchCountdown, isMainnetLaunchLive, isTokenLaunchLive, launchMilestones } from './lib/launch-countdown'
import { isVerifiedLaunch } from '../token/release-state.mjs'
import './launch-countdown.css'

declare const __VEY_LAUNCH_BOOTSTRAP__: { mainnet: unknown; token: unknown }

function FlipDigit({ digit }: { digit: string }) {
  const [face, setFace] = useState({ current: digit, previous: digit })
  if (face.current !== digit) setFace({ current: digit, previous: face.current })

  return <span className="vey-launch-digit">
    {face.current}
    {face.current !== face.previous && <span className="vey-launch-flap-stack" key={face.current}>
      <span className="vey-launch-flap vey-launch-flap-old-bottom"><span>{face.previous}</span></span>
      <span className="vey-launch-flap vey-launch-flap-top"><span>{face.previous}</span></span>
      <span className="vey-launch-flap vey-launch-flap-bottom"><span>{face.current}</span></span>
    </span>}
  </span>
}

function FlipClock({ value }: { value: string }) {
  return <span role="timer" className="vey-launch-clock">
    <span className="vey-launch-clock-readable">{value}</span>
    <span aria-hidden="true" className="vey-launch-clock-faces">
      {value.split(/([0-9]+)/).map((part, index, parts) => /^[0-9]+$/.test(part)
        ? <span className="vey-launch-card" key={index - parts.length}>
          {[...part].map((digit, position) => <FlipDigit key={position - part.length} digit={digit} />)}
        </span>
        : part && <span className="vey-launch-clock-separator" key={index - parts.length}>{part.replace(/ /g, '\u00a0')}</span>)}
    </span>
  </span>
}

export default function LaunchCountdown({ compact = false }: { compact?: boolean } = {}) {
  const [now, setNow] = useState(Date.now)
  const [open, setOpen] = useState(false)
  const [releaseStatus, setReleaseStatus] = useState<unknown>(__VEY_LAUNCH_BOOTSTRAP__.mainnet)
  const [tokenStatus, setTokenStatus] = useState<unknown>(__VEY_LAUNCH_BOOTSTRAP__.token)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()
  const next = launchMilestones.find(({ at }) => at > now)
  const mainnetDue = now >= launchMilestones[0].at
  const mainnetLive = isMainnetLaunchLive(now, releaseStatus)
  const tokenDue = now >= launchMilestones[1].at
  const tokenLive = isTokenLaunchLive(now, tokenStatus)
  const market = tokenLive && isVerifiedLaunch(tokenStatus) ? tokenStatus.market : null

  useEffect(() => {
    if (!next) return
    const tick = () => setNow(Date.now())
    const interval = window.setInterval(tick, 1000)
    window.addEventListener('focus', tick)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', tick)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [next])

  useEffect(() => {
    if (!mainnetDue) return
    let request: AbortController | undefined
    const check = async () => {
      if (document.visibilityState === 'hidden' || request) return
      const controller = new AbortController()
      request = controller
      const timeout = window.setTimeout(() => controller.abort(), 8000)
      try {
        const read = async (url: string, apply: (value: unknown) => void) => {
          try {
            const response = await fetch(url, { cache: 'no-store', signal: controller.signal })
            if (!response.ok) return
            const status: unknown = await response.json()
            if (!controller.signal.aborted) apply(status)
          } catch {
            // An unavailable status endpoint does not invalidate the published build.
          }
        }
        const checks = [read('/veylora-mainnet-status.json', setReleaseStatus)]
        if (tokenDue) checks.push(read('/veylora-token-status.json', setTokenStatus))
        await Promise.all(checks)
      } finally {
        window.clearTimeout(timeout)
        request = undefined
      }
    }
    void check()
    const interval = window.setInterval(check, 60_000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    return () => {
      request?.abort()
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
    }
  }, [mainnetDue, tokenDue])

  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent | FocusEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); button.current?.focus() }
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return <div className={compact ? 'vey-launch vey-launch-compact' : 'vey-launch'} ref={root}>
    <div className={market ? 'vey-launch-actions' : undefined}>
    {market && <a className="vey-launch-button vey-launch-market" href={market} aria-label="$VeyLora is live. Open on Montra">
      <span className="vey-launch-live"><span className="vey-launch-live-dot" aria-hidden="true" />$VeyLora <b>LIVE</b></span>
      <ArrowUpRight size={13} aria-hidden="true" />
    </a>}
    <button className={market ? 'vey-launch-button vey-launch-schedule-toggle' : 'vey-launch-button'} type="button" ref={button} aria-expanded={open} aria-controls={id}
      aria-label={market ? 'Open launch schedule' : tokenLive ? '$VeyLora is live. Open launch schedule' : mainnetLive ? 'VeyLora mainnet is live. Open launch schedule' : next ? `Launch schedule: next up, ${next.name}` : 'Launch schedule: awaiting confirmation'}
      onClick={() => setOpen(value => !value)}>
      {market ? <ChevronDown size={13} aria-hidden="true" /> : tokenLive || mainnetLive
        ? <span className="vey-launch-live"><span className="vey-launch-live-dot" aria-hidden="true" />{tokenLive ? '$VeyLora is live' : 'VeyLora mainnet is live'}</span>
        : <>
          <Timer size={17} aria-hidden="true" />
          <span className="vey-launch-label">{next?.short ?? 'Launch schedule'}</span>
          {next && <FlipClock key={next.iso} value={formatLaunchCountdown(next.at, now)} />}
          <ChevronDown className="vey-launch-caret" size={13} aria-hidden="true" />
        </>}
    </button>
    </div>
    <section className="vey-launch-panel" id={id} hidden={!open} aria-labelledby={id + '-title'}>
      <p className="vey-launch-date">Monday, 14 December 2026</p>
      <h2 id={id + '-title'}>Launch schedule</h2>
      <ul>{launchMilestones.map(({at, iso, name, venue, schedule}) => <li key={iso}>
        <div><strong>{name}</strong><span>{venue} · <time dateTime={iso}>{schedule}</time></span></div>
        {at === launchMilestones[1].at && tokenLive
          ? <a className="vey-launch-token-link" href="/token/" aria-label="Open the verified $VeyLora token page">Live <ArrowUpRight size={14} aria-hidden="true" /></a>
          : <span className={at > now ? 'vey-launch-clock' : 'vey-launch-status'} role={at > now ? 'timer' : undefined}>
            {at > now ? formatLaunchCountdown(at, now) : mainnetLive && at === launchMilestones[0].at ? 'Live' : 'Awaiting confirmation'}
          </span>}
      </li>)}</ul>
      <a href="/roadmap/">View the roadmap <ArrowUpRight size={14} aria-hidden="true" /></a>
    </section>
  </div>
}
