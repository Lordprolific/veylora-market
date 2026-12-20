import { useMemo, useEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ArrowDownLeft, ArrowUpRight, Check, Bell, X } from 'lucide-react'
import type { Address } from 'viem'
import { linkedElysiumWallet } from './lib/elysium-market-auth'
import { ELYSIUM_MAINNET_CHAIN_ID, readHypeVaultConfig } from './lib/hype-vault-config'
import { localVaultId, markVaultActivityRead, vaultJournal } from './lib/hype-vault-storage'
import { vaultActivityChanged, type PaymentActivity } from './lib/vault-activity'

const config = readHypeVaultConfig()

export default function PaymentNotifications({ account, user, db, vaultOpen }: {
  account: string | null; user: string | null; db: SupabaseClient | null; vaultOpen: boolean
}) {
  const id = config && account && user ? localVaultId(ELYSIUM_MAINNET_CHAIN_ID, config.pool, account, config.asset) : null
  const journalsById = useMemo(() => new Map((['HYPE','USDC','VEYLORA'] as const).map(asset =>
    [localVaultId(ELYSIUM_MAINNET_CHAIN_ID, config.pool, account ?? '', asset), asset] as const
  )), [account])
  const [entries, setEntries] = useState<PaymentActivity[]>([])
  const [open, setOpen] = useState(false)
  const [arrival, setArrival] = useState<string | null>(null)
  const wrapper = useRef<HTMLDivElement>(null)
  const bell = useRef<HTMLButtonElement>(null)
  const baseline = useRef<Set<string> | null>(null)
  const unread = entries.filter(entry => !entry.read)

  useEffect(() => {
    if (!id) return
    let active = true
    let sequence = 0
    const load = async () => {
      const reading = ++sequence
      const journals = await Promise.all([...journalsById.keys()].map(key => key ? vaultJournal(key).load().catch(() => null) : null))
      if (!active || reading !== sequence) return
      const next = journals.flatMap(j => j?.activity ?? []).sort((a,b)=>b.at-a.at)
      const previous = baseline.current
      const received = next.find(item => previous && !previous.has(item.id) && !item.read && item.direction !== 'sent')
      if (received && document.visibilityState === 'visible') setArrival(received.id)
      baseline.current = new Set(next.map(item => item.id))
      setEntries(next)
    }
    void load()
    window.addEventListener(vaultActivityChanged, load)
    document.addEventListener('visibilitychange', load)
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load() }, 12_000)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
      window.removeEventListener(vaultActivityChanged, load)
    }
  }, [id,journalsById])

  useEffect(() => {
    if (!open || !id) return
    setArrival(null)
    for (const key of journalsById.keys()) {
      if (key) void markVaultActivityRead(key, entries.filter(item => !item.read).map(item => item.id)).catch(() => {})
    }
  }, [open, id, journalsById, entries])

  useEffect(() => {
    if (!arrival) return
    const timeout = setTimeout(() => setArrival(null), 9000)
    return () => clearTimeout(timeout)
  }, [arrival])

  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrapper.current?.contains(event.target)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      bell.current?.focus()
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  // Reuse the signed-in Vault's encrypted inbox on non-Vault dashboard views.
  // The existing Vault tab handles polling itself; don't ask for a provider,
  // initialize a new journal, process claim links, or sync in a hidden document.
  useEffect(() => {
    if (!config?.hosted || !id || !user || !account || !db || vaultOpen) return
    const settings = config
    let active = true
    let busy = false
    let client: ReturnType<typeof import('./lib/hype-vault').createHypeVault> | null = null
    const token = async () => {
      const { data, error } = await db.auth.getSession()
      const session = data.session
      return active && !error && session?.user.id === user ? session.access_token : null
    }
    const scan = async () => {
      if (busy || !active || document.visibilityState !== 'visible') return
      busy = true
      try {
        if (!client) {
          if (!await vaultJournal(id).load()) return
          const auth = await token()
          if (!auth || await linkedElysiumWallet(auth) !== account || !active) return
          if (!('Buffer' in globalThis)) {
            const { Buffer } = await import('buffer')
            Object.defineProperty(globalThis, 'Buffer', { value: Buffer, configurable: true })
          }
          const { createHypeVault } = await import('./lib/hype-vault')
          if (!active) return
          client = createHypeVault(settings, account as Address, undefined, token)
        }
        if (active && document.visibilityState === 'visible') await client.syncIncoming()
      } catch { /* The same journal will be checked again on the next poll. */ }
      finally { busy = false }
    }
    void scan()
    const timer = window.setInterval(scan, 20_000)
    document.addEventListener('visibilitychange', scan)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', scan)
    }
  }, [account, db, id, user, vaultOpen])

  // The visible Vault monitors its own links. Keep the other asset and
  // non-Vault dashboard views current without requesting wallet access.
  useEffect(() => {
    if (!id || !account || !config) return
    let active = true, busy = false
    const clients = new Map<string, ReturnType<typeof import('./lib/hype-vault').createHypeVault>>()
    const scan = async () => {
      if (!active || busy || document.visibilityState !== 'visible') return
      busy = true
      try {
        for (const [key, asset] of journalsById) {
          if (vaultOpen && key === id) continue
          if (!active) return
          try {
            const journal = await vaultJournal(key).load()
            if (!journal?.outbox.some(e => !e.invoiceId && (e.tracking || e.ticket.startsWith('veylorag1.')))) continue
            let client = clients.get(key)
            if (!client) {
              if (!('Buffer' in globalThis)) {
                const { Buffer } = await import('buffer')
                Object.defineProperty(globalThis, 'Buffer', { value: Buffer, configurable: true })
              }
              const { createHypeVault } = await import('./lib/hype-vault')
              client = createHypeVault({...config,asset},account as Address,undefined)
              clients.set(key,client)
            }
            if (active) await client.syncClaims()
          } catch { /* Retain the entry for the next visible poll. */ }
        }
      } finally { busy = false }
    }
    void scan()
    const timer = setInterval(scan, 20_000)
    document.addEventListener('visibilitychange',scan)
    return () => { active=false; clearInterval(timer); document.removeEventListener('visibilitychange',scan) }
  }, [id,journalsById,account,vaultOpen])

  const arrived = entries.find(entry => entry.id === arrival)
  const announcement = arrived?.direction === 'claimed'
    ? (arrived.kind === 'giveaway' ? 'Your giveaway was claimed' : 'Your private payment was claimed')
    : 'You received a private payment'

  return <div className="vy-dash-notification" ref={wrapper}>
    <button type="button" className="vy-dash-bell" ref={bell} aria-label={unread.length ? `Notifications, ${unread.length} unread` : 'Notifications'}
      aria-expanded={open} aria-controls={open ? 'vy-payment-notifications' : undefined}
      onClick={() => setOpen(value => !value)}>
      <Bell size={18} aria-hidden="true"/>
      {unread.length > 0 && <span className="vy-dash-bell-dot" aria-hidden="true"/>}
    </button>
    <span className="vy-dash-notification-live" role="status">{arrival && !open ? announcement : ''}</span>
    {arrival && !open && <button type="button" className="vy-dash-notification-toast" onClick={() => setOpen(true)}>
      {announcement}
    </button>}
    {open && <section id="vy-payment-notifications" aria-labelledby="vy-payment-title" className="vy-dash-notification-panel">
      <div className="vy-dash-notification-heading">
        <h2 id="vy-payment-title">Notifications</h2>
        <button type="button" className="vy-dash-bell" aria-label="Close notifications" onClick={() => { setOpen(false); bell.current?.focus() }}><X size={16} aria-hidden="true"/></button>
      </div>
      {entries.length ? <ul aria-label="Private payment activity">{entries.map(entry => {
        const Icon = entry.direction === 'claimed' ? Check : entry.direction === 'received' ? ArrowDownLeft : ArrowUpRight
        const label = entry.direction === 'claimed' ? (entry.kind === 'giveaway' ? 'Your giveaway was claimed' : 'Your payment was claimed')
          : entry.kind === 'invoice' ? (entry.direction === 'received' ? 'Invoice payment received' : 'Invoice paid')
          : entry.kind === 'giveaway' ? (entry.direction === 'received' ? 'Giveaway claimed' : 'Giveaway created')
          : (entry.direction === 'received' ? 'Private payment received' : 'Private payment sent')
        return <li key={entry.id}>
          <span className="vy-dash-notification-icon"><Icon size={16} aria-hidden="true"/></span>
          <div><b>{label}{entry.direction === 'claimed' ? ' · #' + entry.id.slice(-6) : ''}</b><small>{new Date(entry.at).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</small></div>
          <span className="vy-dash-notification-amount">{entry.amount} {entry.asset ?? 'HYPE'}</span>
        </li>
      })}</ul> : <p className="vy-dash-notification-empty">{id ? 'No new private payment activity in this browser.' : 'Sign in to see your private payment activity.'}</p>}
    </section>}
  </div>
}
