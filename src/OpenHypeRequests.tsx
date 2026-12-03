import { useEffect, useRef, useState } from 'react'
import { ArrowDownRight, ArrowLeft, ArrowRight, Radio } from 'lucide-react'
import { preferredScroll } from './SiteMotion'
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
  const railRef = useRef<HTMLUListElement>(null)
  const [entered, setEntered] = useState(false)
  const [edges, setEdges] = useState({ start: true, end: true })

  useEffect(() => {
    const section = sectionRef.current
    if (!section) return
    // The hash may be parsed before the client-rendered section exists.
    if (window.location.hash === '#requests' && section.getBoundingClientRect().top >= window.innerHeight) {
      section.scrollIntoView({ block: 'start', behavior: 'instant' })
    }
    if (!('IntersectionObserver' in window)) return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      setEntered(true)
      observer.disconnect()
    }, { threshold: 0.23 })
    observer.observe(section)
    return () => observer.disconnect()
  }, [])

  const count = listings.length
  useEffect(() => {
    const rail = railRef.current
    if (!rail) return
    const sync = () => {
      const next = {
        start: rail.scrollLeft <= 1,
        end: rail.scrollLeft >= rail.scrollWidth - rail.clientWidth - 1,
      }
      setEdges(previous => previous.start === next.start && previous.end === next.end ? previous : next)
    }
    sync()
    rail.addEventListener('scroll', sync, { passive: true })
    const resize = new ResizeObserver(sync)
    resize.observe(rail)
    return () => {
      rail.removeEventListener('scroll', sync)
      resize.disconnect()
    }
  }, [count])

  function step(direction: -1 | 1) {
    const rail = railRef.current
    if (!rail || (direction === -1 ? edges.start : edges.end)) return
    const first = rail.children[0] as HTMLElement | undefined
    const second = rail.children[1] as HTMLElement | undefined
    if (first && second) rail.scrollBy({ left: direction * (second.offsetLeft - first.offsetLeft), behavior: preferredScroll() })
  }

  return (
    <section id="requests" className="vey-requests" ref={sectionRef} aria-labelledby="vey-requests-title" data-entered={entered}>
      <div className="vey-requests-head">
        <div>
          <h2 id="vey-requests-title">Open HYPE requests</h2>
          <p>Browse testnet briefs from the Elysium marketplace.</p>
        </div>
        {(!edges.start || !edges.end) && (
          <div className="vey-requests-controls" aria-label="Scroll requests" role="group">
            <button type="button" aria-label="Previous requests" aria-controls="vey-requests-rail" aria-disabled={edges.start} onClick={() => step(-1)}><ArrowLeft size={19} aria-hidden="true" /></button>
            <button type="button" aria-label="Next requests" aria-controls="vey-requests-rail" aria-disabled={edges.end} onClick={() => step(1)}><ArrowRight size={19} aria-hidden="true" /></button>
          </div>
        )}
      </div>
      <div className="vey-requests-track">
        {count ? (
          <ul id="vey-requests-rail" className="vey-requests-rail" role="list" ref={railRef}>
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
        ) : (
          <div className="vey-request-panel vey-request-empty">
            <div className="vey-request-orbit" aria-hidden="true"><Radio size={24} strokeWidth={1.5} /></div>
            <div>
              <h3>No live requests to display</h3>
              <p>Explore a sample brief or publish the first request for your team.</p>
              <a href="#sample">Explore a sample brief <ArrowRight size={16} aria-hidden="true" /></a>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
