import { useEffect, useRef, useState } from 'react'
import { pageAsset, usdcVaultPath } from './lib/testnet-vault-route'
import { vaultViewHash, type VaultView } from './lib/vault-navigation'

const assets = [
  ['HYPE', 'HYPE', '/vault'],
  ['USDC', 'USDC', usdcVaultPath],
  ['VEYLORA', 'VeyLora', '/veylora/vault'],
] as const

export default function VaultAssetSelector({ view }: { view: VaultView }) {
  const active = assets.findIndex(([id]) => id === pageAsset())
  const [position, setPosition] = useState(active)
  const gesture = useRef<{ id: number; x: number; y: number; start: number; moving: boolean } | null>(null)
  const suppressClick = useRef(false)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    const restore = () => {
      window.clearTimeout(timer.current)
      timer.current = undefined
      gesture.current = null
      suppressClick.current = false
      setPosition(active)
    }
    window.addEventListener('pageshow', restore)
    return () => {
      window.removeEventListener('pageshow', restore)
      window.clearTimeout(timer.current)
    }
  }, [active])

  function choose(index: number) {
    window.clearTimeout(timer.current)
    timer.current = undefined
    setPosition(index)
    if (index === active) return
    // Reload to initialise the destination asset's own journal and client.
    const href = assets[index][2] + vaultViewHash(view)
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) window.location.assign(href)
    else timer.current = window.setTimeout(() => window.location.assign(href), 165)
  }

  return <nav className="vy-dash-vault-assets" aria-label="Vault assets"
    onPointerDown={e => {
      if (!e.isPrimary || e.button !== 0 || timer.current !== undefined) return
      suppressClick.current = false
      const link = (e.target as HTMLElement).closest('a')
      if (!link) return
      gesture.current = { id:e.pointerId, x:e.clientX, y:e.clientY, start:Number(link.dataset.index), moving:false }
    }}
    onPointerMove={e => {
      const g = gesture.current
      if (!g || g.id !== e.pointerId) return
      const dx = e.clientX - g.x
      if (!g.moving) {
        if (Math.abs(dx) < 7) return
        if (Math.abs(e.clientY - g.y) > Math.abs(dx)) { gesture.current = null; return }
        g.moving = true
        e.currentTarget.setPointerCapture(e.pointerId)
      }
      const step = e.currentTarget.querySelector('a')!.getBoundingClientRect().width
      setPosition(Math.min(2, Math.max(0, g.start + dx / step)))
    }}
    onPointerUp={e => {
      const g = gesture.current
      if (!g || g.id !== e.pointerId) return
      gesture.current = null
      if (!g.moving) return
      suppressClick.current = true
      const dx = e.clientX - g.x
      const step = e.currentTarget.querySelector('a')!.getBoundingClientRect().width
      const shift = Math.abs(dx) < Math.min(30, step * .3) ? 0 : Math.sign(dx) * Math.max(1, Math.round(Math.abs(dx) / step))
      choose(shift ? Math.min(2, Math.max(0, g.start + shift)) : active)
    }}
    onPointerCancel={() => { gesture.current = null; setPosition(active) }}>
    <span aria-hidden="true" className="vy-asset-lens" style={{
      transform: 'translateX(' + position * 100 + '%)',
      transitionDuration: gesture.current?.moving ? '0ms' : undefined,
    }}/>
    {assets.map(([id, label, path], i) => <a key={id} data-index={i} draggable={false}
      aria-current={i === active ? 'page' : undefined}
      data-lit={Math.round(position) === i}
      href={path + vaultViewHash(view)}
      onKeyDown={e => {
        if (e.altKey || e.ctrlKey || e.metaKey) return
        const next = { ArrowLeft:(i+2)%3, ArrowRight:(i+1)%3, Home:0, End:2 }[e.key]
        if (next === undefined) return
        e.preventDefault()
        e.currentTarget.parentElement?.querySelectorAll('a')[next].focus()
      }}
      onClick={e => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
        e.preventDefault()
        if (e.detail && suppressClick.current) return
        choose(i)
      }}>{label}</a>)}
  </nav>
}
