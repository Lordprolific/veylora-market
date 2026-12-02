import { useEffect } from 'react'

const target = '[data-scroll-reveal]'

export function preferredScroll() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
}

export default function SiteMotion() {
  useEffect(() => {
    const root = document.body
    if (!root || !('IntersectionObserver' in window)) return
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const seen = new WeakSet<Element>()
    const animations = new Set<Animation>()
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        observer.unobserve(entry.target)
        if (preference.matches || typeof entry.target.animate !== 'function') continue
        const order = Number(entry.target.getAttribute('data-scroll-reveal') || 0)
        const animation = entry.target.animate(
          [{ opacity: 0.76, transform: 'translateY(14px)' }, { opacity: 1, transform: 'translateY(0)' }],
          { duration: 550, delay: Math.min(order, 4) * 55, easing: 'cubic-bezier(.2,.75,.25,1)' },
        )
        animations.add(animation)
        const forget = () => animations.delete(animation)
        animation.onfinish = forget
        animation.oncancel = forget
      }
    }, { rootMargin: '0px 0px -28px', threshold: 0 })

    function register(item: Element) {
      if (seen.has(item)) return
      const bounds = item.getBoundingClientRect()
      if (!bounds.width || !bounds.height) return
      seen.add(item)
      // Already-visible content and restored scroll positions never need an entrance.
      if (bounds.top >= window.innerHeight) observer.observe(item)
    }
    root.querySelectorAll(target).forEach(register)
    const dynamic = new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'attributes' && record.target instanceof Element && !record.target.hasAttribute('hidden')) {
          if (record.target.matches(target)) register(record.target)
          record.target.querySelectorAll(target).forEach(register)
        }
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue
          if (node.matches(target)) register(node)
          node.querySelectorAll(target).forEach(register)
        }
        for (const node of record.removedNodes) {
          if (!(node instanceof Element)) continue
          if (node.matches(target)) observer.unobserve(node)
          node.querySelectorAll(target).forEach(item => observer.unobserve(item))
        }
      }
    })
    dynamic.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] })
    const stopMotion = () => {
      if (preference.matches) for (const animation of animations) animation.cancel()
    }
    preference.addEventListener('change', stopMotion)
    return () => {
      dynamic.disconnect()
      observer.disconnect()
      preference.removeEventListener('change', stopMotion)
      for (const animation of animations) animation.cancel()
    }
  }, [])

  return <div className="vey-scroll-progress" aria-hidden="true" />
}
