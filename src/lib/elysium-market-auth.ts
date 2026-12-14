import type { SupabaseClient } from '@supabase/supabase-js'
import { stringToHex } from 'viem'

export const ELYSIUM_CHAIN_ID = '0x1863d'
const chain = {
  chainId: ELYSIUM_CHAIN_ID,
  chainName: 'Elysium Mainnet',
  nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
  rpcUrls: ['https://rpc.elysium.kinetiq.xyz'],
}
export type Provider = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>
  on?(name: string, listener: (...args: unknown[]) => void): void
  removeListener?(name: string, listener: (...args: unknown[]) => void): void
}
type WalletResponse = {
  ok?: boolean; verified?: boolean; message?: string; error?: string;
  identityAddress?: string; challengeId?: string;
  identity?: { identity_address: string; network: string } | null;
}

type InjectedProvider = Provider & {
  providers?: unknown[]; isRabby?: boolean; isMetaMask?: boolean; isOkxWallet?: boolean;
  isOKExWallet?: boolean; isCoinbaseWallet?: boolean; isBraveWallet?: boolean;
  isTrust?: boolean; isTrustWallet?: boolean; isBitKeep?: boolean; isPhantom?: boolean;
}
type WalletWindow = Window & {
  ethereum?: InjectedProvider; okxwallet?: unknown; okexchain?: unknown; bitkeep?: unknown;
  trustwallet?: unknown; coinbaseWalletExtension?: unknown; phantom?: unknown;
}
export type MarketWallet = { id: string; name: string; provider: Provider }
const preferenceKey = 'veylora:evm-wallet'
const isProvider = (value: unknown): value is InjectedProvider =>
  typeof value === 'object' && value !== null && typeof (value as Provider).request === 'function'
const evm = (value: unknown) => {
  const nested = (value as { ethereum?: unknown } | null)?.ethereum
  return isProvider(nested) ? nested : isProvider(value) ? value : undefined
}
export const isOkxWallet = (wallet: MarketWallet) => /^(?:com\.(?:okex|okx)\.wallet|com\.okx)$/i.test(wallet.id.split(':')[1] ?? '') ||
  /^(?:okx|okex)(?: wallet)?$/i.test(wallet.name)

function walletProduct(provider: InjectedProvider): [string, string] | undefined {
  if (provider.isOkxWallet || provider.isOKExWallet) return ['com.okex.wallet', 'OKX Wallet']
  if (provider.isRabby) return ['io.rabby', 'Rabby']
  if (provider.isCoinbaseWallet) return ['com.coinbase.wallet', 'Coinbase Wallet']
  if (provider.isTrust || provider.isTrustWallet) return ['com.trustwallet.app', 'Trust Wallet']
  if (provider.isBitKeep) return ['com.bitget.web3', 'Bitget Wallet']
  if (provider.isPhantom) return ['app.phantom', 'Phantom']
  if (provider.isBraveWallet) return ['com.brave.wallet', 'Brave Wallet']
  if (provider.isMetaMask) return ['io.metamask', 'MetaMask']
}

function legacyWallets(): MarketWallet[] {
  const host = window as WalletWindow
  const explicit = new Map<Provider, [string, string]>()
  const register = (provider: Provider | undefined, id: string, name: string) => {
    if (provider && !explicit.has(provider)) explicit.set(provider, [id, name])
  }
  register(evm(host.okxwallet) ?? evm(host.okexchain), 'com.okex.wallet', 'OKX Wallet')
  register(evm(host.bitkeep), 'com.bitget.web3', 'Bitget Wallet')
  register(evm(host.trustwallet), 'com.trustwallet.app', 'Trust Wallet')
  register(evm(host.coinbaseWalletExtension), 'com.coinbase.wallet', 'Coinbase Wallet')
  // Phantom's top-level object can expose non-EVM wallets as well.
  register(evm((host.phantom as { ethereum?: unknown } | undefined)?.ethereum), 'app.phantom', 'Phantom')
  const items = [...explicit.keys(), ...(Array.isArray(host.ethereum?.providers) ? host.ethereum.providers : []), host.ethereum]
  const counts = new Map<string, number>()
  return [...new Set(items.filter(isProvider))].map((provider, i) => {
    const [id, name] = explicit.get(provider) ?? walletProduct(provider) ?? ['browser-' + i, 'Browser wallet']
    const order = counts.get(id) ?? 0
    counts.set(id, order + 1)
    return { id: 'legacy:' + id + ':' + order, name, provider }
  })
}

export function preferredMarketWallet(wallets: MarketWallet[]) {
  let saved: string | null = null
  try { saved = window.localStorage.getItem(preferenceKey) } catch {}
  const named = wallets.filter(wallet => !wallet.id.startsWith('legacy:browser-'))
  // A browser can inject a generic multiplexer alongside real wallet providers.
  // Prefer the named provider unless this is a generic-only browser.
  const choices = named.length ? named : wallets
  return choices.find(wallet => wallet.id === saved)
    ?? choices.find(wallet => saved?.startsWith('eip6963:') && wallet.id.slice(0, wallet.id.lastIndexOf(':')) === saved.slice(0, saved.lastIndexOf(':')))
    ?? choices.find(wallet => wallet.provider === marketWalletProvider())
    ?? choices[0]
}

export function rememberMarketWallet(wallet: MarketWallet) {
  try { window.localStorage.setItem(preferenceKey, wallet.id); window.localStorage.removeItem('veylora:wallet-disconnected') } catch {}
}

export function marketWalletProvider() {
  const provider = (window as Window & { ethereum?: Provider }).ethereum
  return isProvider(provider) ? provider : legacyWallets()[0]?.provider
}

export function watchMarketWallets(onChange: (wallets: MarketWallet[]) => void) {
  const announced = new Map<string, MarketWallet>()
  const update = () => {
    const seen = new Set<Provider>()
    const legacy = legacyWallets()
    const okxProviders = new Set(legacy.filter(isOkxWallet).map(wallet => wallet.provider))
    onChange([...announced.values(), ...legacy].map(wallet =>
      okxProviders.has(wallet.provider) ? { ...wallet, name: 'OKX Wallet' } : wallet,
    ).filter(({ provider }) => {
      if (seen.has(provider)) return false
      seen.add(provider)
      return true
    }))
  }
  const accept = (event: Event) => {
    const detail = (event as CustomEvent<{ info?: { uuid?: string; rdns?: string; name?: string }; provider?: unknown }>).detail
    if (!isProvider(detail?.provider) || typeof detail.info?.uuid !== 'string' ||
      typeof detail.info.name !== 'string' || !detail.info.name.trim() || announced.has(detail.info.uuid)) return
    const id = typeof detail.info.rdns === 'string' ? detail.info.rdns.slice(0, 100) : ''
    // Treat provider metadata as display text only. Do not render wallet-supplied icon URLs.
    announced.set(detail.info.uuid, { id: 'eip6963:' + id + ':' + detail.info.uuid, name: detail.info.name.trim().slice(0, 60), provider: detail.provider })
    update()
  }
  window.addEventListener('eip6963:announceProvider', accept)
  window.addEventListener('ethereum#initialized', update)
  window.dispatchEvent(new Event('eip6963:requestProvider'))
  update()
  // Extensions and wallet WebViews do not all inject before page scripts.
  const timers = [250, 800, 1800, 3500].map(delay => window.setTimeout(update, delay))
  window.addEventListener('okxwallet#initialized', update)
  window.addEventListener('pageshow', update)
  window.addEventListener('focus', update)
  return () => {
    timers.forEach(timer => window.clearTimeout(timer))
    window.removeEventListener('okxwallet#initialized', update)
    window.removeEventListener('pageshow', update)
    window.removeEventListener('focus', update)
    window.removeEventListener('eip6963:announceProvider', accept)
    window.removeEventListener('ethereum#initialized', update)
  }
}

export async function readAuthorizedAccount(provider: Provider) {
  const accounts = await provider.request({method:'eth_accounts'})
  const account = Array.isArray(accounts) ? accounts[0] : null
  return typeof account === 'string' && /^0x[0-9a-f]{40}$/i.test(account) ? account.toLowerCase() : null
}

export async function readMarketWallet(provider: Provider): Promise<string | null> {
  const [chainId, accounts] = await Promise.all([provider.request({ method: 'eth_chainId' }), provider.request({ method: 'eth_accounts' })])
  const account = Array.isArray(accounts) ? accounts[0] : null
  return typeof chainId === 'string' && chainId.toLowerCase() === ELYSIUM_CHAIN_ID && typeof account === 'string' && /^0x[0-9a-f]{40}$/i.test(account)
    ? account.toLowerCase() : null
}

async function walletApi(token: string, body?: Record<string, unknown>): Promise<WalletResponse> {
  const response = await fetch('/api/auth/elysium', {
    method: body ? 'POST' : 'GET',
    headers: { authorization: 'Bearer ' + token, accept: 'application/json', ...(body && { 'content-type': 'application/json' }) },
    body: body ? JSON.stringify(body) : undefined, cache: 'no-store',
  })
  const result = await response.json().catch(() => null) as WalletResponse | null
  if (!response.ok || !result?.ok) throw new Error(result?.error ?? 'Elysium wallet sign-in is not available right now.')
  return result
}

export async function linkedElysiumWallet(token: string) {
  const result = await walletApi(token)
  return result.verified && result.identity?.network === 'elysium-mainnet'
    ? result.identity.identity_address.toLowerCase() : null
}

export async function connectElysiumMarket(client: SupabaseClient, provider = marketWalletProvider()) {
  if (!provider) throw new Error('Open Veylora in an Ethereum-compatible wallet browser or enable a browser wallet.')
  if (!await readAuthorizedAccount(provider)) await provider.request({ method: 'eth_requestAccounts' })
  const selected = await provider.request({ method: 'eth_chainId' })
  if (typeof selected !== 'string' || selected.toLowerCase() !== ELYSIUM_CHAIN_ID) {
    try { await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: ELYSIUM_CHAIN_ID }] }) }
    catch (error) {
      const failure = error as { code?: number; data?: { originalError?: { code?: number } } }
      if (failure?.code !== 4902 && failure?.data?.originalError?.code !== 4902) throw error
      await provider.request({ method: 'wallet_addEthereumChain', params: [chain] })
      const afterAdd = await provider.request({ method: 'eth_chainId' })
      if (typeof afterAdd !== 'string' || afterAdd.toLowerCase() !== ELYSIUM_CHAIN_ID) {
        await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: ELYSIUM_CHAIN_ID }] })
      }
    }
  }
  return linkActiveElysiumWallet(client, provider)
}

export async function linkActiveElysiumWallet(
  client: SupabaseClient, provider: Provider, expectedAddress?: string, isCurrent = () => true,
) {
  const address = await readMarketWallet(provider)
  if (!address) throw new Error('Select Elysium Mainnet (99901) in your wallet.')
  const assertActive = async () => {
    if (!isCurrent() || (expectedAddress && expectedAddress !== address) ||
      await readMarketWallet(provider) !== address || !isCurrent()) {
      throw new Error('Your active wallet or network changed. Reconnect on Elysium Mainnet.')
    }
  }
  await assertActive()
  const current = await client.auth.getSession()
  if (current.error) throw current.error
  let session = current.data.session
  const linked = session ? await linkedElysiumWallet(session.access_token) : null
  if (session && linked && linked !== address) {
    if (!session.user.is_anonymous) throw new Error('Disconnect your previous account before switching wallets.')
    await assertActive()
    const { error } = await client.auth.signOut({scope:'local'})
    if (error) throw error
    session = null
  }
  if (!session) {
    const anonymous = await client.auth.signInAnonymously()
    if (anonymous.error) throw new Error('Veylora could not start a secure session. Please try again.')
    session = anonymous.data.session
  }
  if (!session?.access_token) throw new Error('A Veylora session is required. Please reconnect.')
  if (linked !== address) {
    const challenge = await walletApi(session.access_token, { action: 'challenge', address })
    if (!challenge.challengeId || !challenge.message) throw new Error('Veylora did not receive a wallet sign-in challenge.')
    await assertActive()
    const signature = await provider.request({ method: 'personal_sign', params: [stringToHex(challenge.message), address] })
    if (typeof signature !== 'string') throw new Error('The wallet did not return a signature.')
    await assertActive()
    const verified = await walletApi(session.access_token, { action: 'verify', address, challengeId: challenge.challengeId, signature })
    if (verified.identityAddress?.toLowerCase() !== address) throw new Error('The linked wallet did not match the active wallet.')
  }
  await assertActive()
  return { address, session }
}
