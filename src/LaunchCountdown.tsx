import { useEffect, useId, useRef, useState } from 'react'
import { ArrowUpRight, ChevronDown, Timer } from 'lucide-react'
import { formatLaunchCountdown, launchMilestones } from './lib/launch-countdown'
import './launch-countdown.css'

export default function LaunchCountdown({ compact = false }: { compact?: boolean } = {}) {
  const [now, setNow] = useState(Date.now)
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()
  const next = launchMilestones.find(({ at }) => at > now)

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
    <button className="vey-launch-button" type="button" ref={button} aria-expanded={open} aria-controls={id}
      aria-label={next ? `Launch schedule: next up, ${next.name}` : 'Launch schedule: awaiting confirmation'}
      onClick={() => setOpen(value => !value)}>
      <Timer size={17} aria-hidden="true" />
      <span className="vey-launch-label">{next?.short ?? 'Launch schedule'}</span>
      {next && <span className="vey-launch-clock" role="timer">{formatLaunchCountdown(next.at, now)}</span>}
      <ChevronDown className="vey-launch-caret" size={13} aria-hidden="true" />
    </button>
    <section className="vey-launch-panel" id={id} hidden={!open} aria-labelledby={id + '-title'}>
      <p className="vey-launch-date">Monday, 14 December 2026</p>
      <h2 id={id + '-title'}>Launch schedule</h2>
      <ul>{launchMilestones.map(({at, iso, name, venue, schedule}) => <li key={iso}>
        <div><strong>{name}</strong><span>{venue} · <time dateTime={iso}>{schedule}</time></span></div>
        <span className={at > now ? 'vey-launch-clock' : 'vey-launch-status'} role={at > now ? 'timer' : undefined}>
          {at > now ? formatLaunchCountdown(at, now) : 'Awaiting confirmation'}
        </span>
      </li>)}</ul>
      <a href="/roadmap/">View the roadmap <ArrowUpRight size={14} aria-hidden="true" /></a>
    </section>
  </div>
}
