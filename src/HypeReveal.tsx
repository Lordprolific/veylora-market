import { useEffect, useRef } from 'react'

// HYPE token silhouette used by Cloak's Elysium app (apps/web/public/tokens/hype.svg).
const hype = 'M107.239 64.289c.078 7.086-1.404 13.858-4.315 20.327-4.158 9.213-14.125 16.746-23.227 8.728-7.423-6.536-8.8-19.804-19.922-21.746-14.715-1.785-15.07 15.289-24.683 17.218-10.715 2.178-14.27-15.853-14.112-24.042s2.335-19.698 11.646-19.698c10.716 0 11.437 16.233 25.037 15.354 13.47-.919 13.706-17.808 22.506-25.04 7.594-6.246 16.525-1.666 20.997 5.854 4.145 6.955 5.968 15.118 6.059 23.045z'

export default function HypeReveal() {
  const ref=useRef<SVGSVGElement>(null)
  useEffect(()=>{
    const layer=ref.current, hero=layer?.parentElement
    if(!hero || !layer)return
    const reduced=matchMedia('(prefers-reduced-motion: reduce)')
    const hide=()=>{layer.dataset.active='false'}
    function move(event:PointerEvent){
      if(reduced.matches || !hero || !layer)return
      const box=hero.getBoundingClientRect()
      layer.style.setProperty('--px',(event.clientX-box.left)+'px')
      layer.style.setProperty('--py',(event.clientY-box.top)+'px')
      layer.dataset.active='true'
    }
    const release=(event:PointerEvent)=>{if(event.pointerType!=='mouse')hide()}
    hero.addEventListener('pointermove',move)
    hero.addEventListener('pointerdown',move)
    hero.addEventListener('pointerleave',hide)
    hero.addEventListener('pointercancel',hide)
    hero.addEventListener('pointerup',release)
    reduced.addEventListener('change',hide)
    return ()=>{
      hero.removeEventListener('pointermove',move)
      hero.removeEventListener('pointerdown',move)
      hero.removeEventListener('pointerleave',hide)
      hero.removeEventListener('pointercancel',hide)
      hero.removeEventListener('pointerup',release)
      reduced.removeEventListener('change',hide)
    }
  },[])
  return <svg ref={ref} className="hype-reveal" aria-hidden="true" focusable="false">
    <defs>
      <symbol id="hype-token" viewBox="0 0 128 128"><circle cx="64" cy="64" r="60" fill="var(--paper)" stroke="currentColor" strokeWidth="2"/><circle cx="64" cy="64" r="54" fill="none" stroke="currentColor" strokeDasharray="1 4" strokeWidth="3"/><path d={hype} fill="currentColor"/></symbol>
      <pattern id="hype-field" width="146" height="112" patternUnits="userSpaceOnUse"><use href="#hype-token" x="2" y="4" width="66" height="66"/><use href="#hype-token" x="87" y="61" width="43" height="43"/></pattern>
    </defs>
    <rect width="100%" height="100%" fill="url(#hype-field)"/>
  </svg>
}
