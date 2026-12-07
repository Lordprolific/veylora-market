import type { SupabaseClient } from '@supabase/supabase-js'
import { stringToHex } from 'viem'

export const ELYSIUM_CHAIN_ID = '0x185d9'
const chain = {
  chainId: ELYSIUM_CHAIN_ID,
  chainName: 'Elysium Testnet',
  nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
  rpcUrls: ['https://testnet-rpc.elysium.kinetiq.xyz'],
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

type InjectedProvider = Provider & { providers?: unknown[]; isRabby?: boolean; isMetaMask?: boolean; isOkxWallet?: boolean; isCoinbaseWallet?: boolean }
export type MarketWallet = { id: string; name: string; provider: Provider }
const preferenceKey = 'veylora:evm-wallet'
const isProvider = (value: unknown): value is InjectedProvider =>
  typeof value === 'object' && value !== null && typeof (value as Provider).request === 'function'

function legacyWallets(): MarketWallet[] {
  const host = window as Window & { ethereum?: InjectedProvider; okxwallet?: unknown }
  const okx = host.okxwallet && (host.okxwallet as { ethereum?: unknown }).ethereum || host.okxwallet
  const items = [...(Array.isArray(host.ethereum?.providers) ? host.ethereum.providers : []), host.ethereum].filter(p => p !== okx)
  return [okx, ...items].filter(isProvider).map((provider, i) => {
    const label = provider === okx || provider.isOkxWallet ? ['com.okex.wallet', 'OKX Wallet']
      : provider.isRabby ? ['io.rabby', 'Rabby'] : provider.isCoinbaseWallet ? ['com.coinbase.wallet', 'Coinbase Wallet']
      : provider.isMetaMask ? ['io.metamask', 'MetaMask'] : ['browser-' + i, 'Browser wallet' + (i > 0 ? ' ' + (i + 1) : '')]
    return { id: 'legacy:' + label[0] + ':' + i, name: label[1], provider }
  })
}

export function preferredMarketWallet(wallets: MarketWallet[]) {
  let saved: string | null = null
  try { saved = window.localStorage.getItem(preferenceKey) } catch {}
  return wallets.find(wallet => wallet.id === saved) ?? wallets.find(wallet => saved?.startsWith('eip6963:') && wallet.id.slice(0, wallet.id.lastIndexOf(':')) === saved.slice(0, saved.lastIndexOf(':'))) ?? wallets.find(wallet => wallet.provider === marketWalletProvider()) ?? wallets[0]
}

export function rememberMarketWallet(wallet: MarketWallet) {
  try { window.localStorage.setItem(preferenceKey, wallet.id) } catch {}
}

export function marketWalletProvider() {
  const provider = (window as Window & { ethereum?: Provider }).ethereum
  return isProvider(provider) ? provider : legacyWallets()[0]?.provider
}

export function watchMarketWallets(onChange: (wallets: MarketWallet[]) => void) {
  const announced = new Map<string, MarketWallet>()
  const update = () => {
    const seen = new Set<Provider>()
    onChange([...announced.values(), ...legacyWallets()].filter(({ provider }) => {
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
  const timer = window.setTimeout(update, 800)
  return () => {
    window.clearTimeout(timer)
    window.removeEventListener('eip6963:announceProvider', accept)
    window.removeEventListener('ethereum#initialized', update)
  }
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
  return result.verified && result.identity?.network === 'elysium-testnet'
    ? result.identity.identity_address.toLowerCase() : null
}

export async function connectElysiumMarket(client: SupabaseClient, provider = marketWalletProvider()) {
  if (!provider) throw new Error('Open Veylora in an Ethereum-compatible wallet browser or enable a browser wallet.')
  await provider.request({ method: 'eth_requestAccounts' })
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
  if (!address) throw new Error('Select Elysium Testnet (99801) in your wallet.')
  const assertActive = async () => {
    if (!isCurrent() || (expectedAddress && expectedAddress !== address) ||
      await readMarketWallet(provider) !== address || !isCurrent()) {
      throw new Error('Your active wallet or network changed. Reconnect on Elysium Testnet.')
    }
  }
  await assertActive()
  const current = await client.auth.getSession()
  if (current.error) throw current.error
  let session = current.data.session
  if (!session) {
    const anonymous = await client.auth.signInAnonymously()
    if (anonymous.error) throw new Error('Veylora could not start a secure session. Please try again.')
    session = anonymous.data.session
  }
  if (!session?.access_token) throw new Error('A Veylora session is required. Please reconnect.')
  if (await linkedElysiumWallet(session.access_token) !== address) {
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
