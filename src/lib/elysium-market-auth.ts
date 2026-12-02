import type { SupabaseClient } from '@supabase/supabase-js'
import { stringToHex } from 'viem'

export const ELYSIUM_CHAIN_ID = '0x185d9'
const chain = {
  chainId: ELYSIUM_CHAIN_ID,
  chainName: 'Elysium Testnet',
  nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
  rpcUrls: ['https://testnet-rpc.elysium.kinetiq.xyz'],
}
type Provider = {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>
  on?(name: string, listener: () => void): void
  removeListener?(name: string, listener: () => void): void
}
type WalletResponse = {
  ok?: boolean; verified?: boolean; message?: string; error?: string;
  identityAddress?: string; challengeId?: string;
  identity?: { identity_address: string; network: string } | null;
}

export function marketWalletProvider() {
  return (window as Window & { ethereum?: Provider }).ethereum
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

export async function connectElysiumMarket(client: SupabaseClient) {
  const provider = marketWalletProvider()
  if (!provider) throw new Error('Open Veylora in an Ethereum-compatible wallet browser or enable a browser wallet.')
  await provider.request({ method: 'eth_requestAccounts' })
  const selected = await provider.request({ method: 'eth_chainId' })
  if (typeof selected !== 'string' || selected.toLowerCase() !== ELYSIUM_CHAIN_ID) {
    try { await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: ELYSIUM_CHAIN_ID }] }) }
    catch (error) {
      if ((error as { code?: number })?.code !== 4902) throw error
      await provider.request({ method: 'wallet_addEthereumChain', params: [chain] })
      await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: ELYSIUM_CHAIN_ID }] })
    }
  }
  const address = await readMarketWallet(provider)
  if (!address) throw new Error('Select Elysium Testnet (99801) in your wallet.')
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
    const signature = await provider.request({ method: 'personal_sign', params: [stringToHex(challenge.message), address] })
    if (typeof signature !== 'string' || await readMarketWallet(provider) !== address) {
      throw new Error('Your wallet or network changed while signing. Reconnect on Elysium Testnet.')
    }
    const verified = await walletApi(session.access_token, { action: 'verify', address, challengeId: challenge.challengeId, signature })
    if (verified.identityAddress?.toLowerCase() !== address) throw new Error('The linked wallet did not match the active wallet.')
  }
  if (await readMarketWallet(provider) !== address) throw new Error('Your active wallet or network changed. Reconnect on Elysium Testnet.')
  return { address, session }
}
