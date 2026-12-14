import { useEffect, useState } from 'react'
import { ELYSIUM_CHAIN_ID, readAuthorizedAccount, type Provider } from './elysium-market-auth'

type Connection = { provider: Provider; address: string; onElysium: boolean }

// Restore only accounts already exposed to this site. Never prompt or switch chains here.
export function useWalletConnection(provider?: Provider) {
  const [state, setState] = useState<Connection | null>(null)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!provider) { setState(null); return }
    let version = 0
    let timer: number | undefined
    let delay = 350
    const clear = () => {
      version++
      window.clearTimeout(timer)
      setState(null)
    }
    const sync = async () => {
      window.clearTimeout(timer)
      const id = ++version
      const retry = () => {
        if (id !== version) return
        timer = window.setTimeout(sync, delay)
        delay = Math.min(delay * 2, 8000)
      }
      timer = window.setTimeout(sync, 8000)
      try {
        const [address, chain] = await Promise.all([
          readAuthorizedAccount(provider), provider.request({ method:'eth_chainId' }),
        ])
        if (id !== version) return
        window.clearTimeout(timer)
        if (!address) { setState(null); retry(); return }
        const onElysium = typeof chain === 'string' && chain.toLowerCase() === ELYSIUM_CHAIN_ID
        setState(previous => previous?.provider === provider && previous.address === address && previous.onElysium === onElysium
          ? previous : { provider, address, onElysium })
      } catch {
        if (id !== version) return
        window.clearTimeout(timer)
        setState(null)
        retry()
      }
    }
    const wake = () => { delay = 350; void sync() }
    const accounts = (value: unknown) => {
      if (Array.isArray(value) && !value.length) { clear(); return }
      clear()
      wake()
    }
    const chain = () => {
      setState(old => old ? { ...old, onElysium:false } : null)
      wake()
    }
    wake()
    provider.on?.('accountsChanged',accounts)
    provider.on?.('chainChanged',chain)
    provider.on?.('connect',wake)
    provider.on?.('disconnect',clear)
    window.addEventListener('focus',wake)
    window.addEventListener('pageshow',wake)
    document.addEventListener('visibilitychange',wake)
    return () => {
      version++
      window.clearTimeout(timer)
      provider.removeListener?.('accountsChanged',accounts)
      provider.removeListener?.('chainChanged',chain)
      provider.removeListener?.('connect',wake)
      provider.removeListener?.('disconnect',clear)
      window.removeEventListener('focus',wake)
      window.removeEventListener('pageshow',wake)
      document.removeEventListener('visibilitychange',wake)
    }
  },[provider,revision])
  return { connection: state && state.provider === provider ? state : null, refresh: () => setRevision(n=>n+1) }
}
