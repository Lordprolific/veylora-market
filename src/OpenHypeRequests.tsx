import { useEffect, useRef, useState, type FocusEvent, type PointerEvent } from 'react'
import { ArrowDownRight, ArrowRight, Pause, Play, Radio } from 'lucide-react'
import './open-hype-requests.css'

export type Listing = {
  id: string
  title: string
  closesAt: string
  status: string
  demo: boolean
  category: string
  currency: string
}

export default function OpenHypeRequests({ listings, categoryLabel }: {
  listings: Listing[]
  categoryLabel: (category: string) => string
}) {
  const sectionRef = useRef<HTMLElement>(null)
  const windowRef = useRef<HTMLDivElement>(null)
  const railRef = useRef<HTMLUListElement>(null)
  const [inView, setInView] = useState(false)
  const [paused, setPaused] = useState(false)
  const [holding, setHolding] = useState(false)
  const [keyboard, setKeyboard] = useState(false)

  useEffect(() => {
    const section = sectionRef.current
    if (!section) return
    if (window.location.hash === '#requests' && section.getBoundingClientRect().top >= window.innerHeight) {
      section.scrollIntoView({ block: 'start', behavior: 'instant' })
    }
    if (!('IntersectionObserver' in window)) {
      setInView(true)
      return
    }
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting))
    observer.observe(section)
    return () => observer.disconnect()
  }, [])

  const count = listings.length
  useEffect(() => {
    const viewport = windowRef.current
    const rail = railRef.current
    if (!viewport || !rail) return
    const measure = () => {
      const width = viewport.clientWidth
      const first = rail.firstElementChild as HTMLElement | null
      const last = rail.lastElementChild as HTMLElement | null
      const span = first && last ? last.offsetLeft - first.offsetLeft + last.offsetWidth : 0
      if (!width || !span) return
      const speed = width < 640 ? 44 : 56
      const initial = count === 1 ? (width - span) / 2 : width * 0.07
      viewport.style.setProperty('--req-enter', width + 'px')
      viewport.style.setProperty('--req-exit', -span + 'px')
      viewport.style.setProperty('--req-duration', (width + span) / speed + 's')
      viewport.style.setProperty('--req-delay', -(width - initial) / speed + 's')
      viewport.dataset.ready = 'true'
    }
    measure()
    if (!('ResizeObserver' in window)) return
    const resize = new ResizeObserver(measure)
    resize.observe(viewport)
    resize.observe(rail)
    return () => resize.disconnect()
  }, [count])

  function focusCard(event: FocusEvent<HTMLDivElement>) {
    const target = event.target
    if (!target.matches(':focus-visible')) return
    setKeyboard(true)
    requestAnimationFrame(() => {
      if (document.activeElement === target) target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    })
  }

  function releaseFocus(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      event.currentTarget.scrollLeft = 0
      setKeyboard(false)
    }
  }

  function holdOnTouch(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'touch') setHolding(true)
  }

  return (
    <section id="requests" className="vey-requests" ref={sectionRef} aria-labelledby="vey-requests-title">
      <div className="vey-requests-head">
        <div>
          <h2 id="vey-requests-title">Open HYPE requests</h2>
          <p>Browse testnet briefs from the Elysium marketplace.</p>
        </div>
        {count > 0 && (
          <button className="vey-requests-toggle" type="button" aria-label={paused ? 'Play request motion' : 'Pause request motion'} onClick={() => setPaused(value => !value)}>
            {paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
            <span>{paused ? 'Play' : 'Pause'}</span>
          </button>
        )}
      </div>
      {count ? (
        <div
          className="vey-requests-window"
          ref={windowRef}
          data-in-view={inView}
          data-paused={paused || holding}
          data-keyboard={keyboard}
          onPointerDown={holdOnTouch}
          onPointerUp={() => setHolding(false)}
          onPointerCancel={() => setHolding(false)}
          onFocusCapture={focusCard}
          onBlurCapture={releaseFocus}
        >
          <ul className="vey-requests-rail" role="list" ref={railRef}>
            {listings.map(listing => (
              <li key={listing.id}>
                <a className="vey-request-panel" href={'/marketplace#request-' + encodeURIComponent(listing.id)}>
                  <div className="vey-request-meta"><small>{categoryLabel(listing.category)}</small><ArrowDownRight size={17} aria-hidden="true" /></div>
                  <h3>{listing.title}</h3>
                  <span className="vey-request-deadline">Closes {new Date(listing.closesAt).toLocaleString()}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="vey-requests-empty-track">
          <div className="vey-request-panel vey-request-empty">
            <div className="vey-request-orbit" aria-hidden="true"><Radio size={24} strokeWidth={1.5} /></div>
            <div>
              <h3>No live requests to display</h3>
              <p>Explore a sample brief or publish the first request for your team.</p>
              <a href="#sample">Explore a sample brief <ArrowRight size={16} aria-hidden="true" /></a>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
