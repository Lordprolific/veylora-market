import { ELYSIUM_CHAIN_ID, readMarketWallet, type Provider } from './elysium-market-auth'
import { HYPE_RPC } from './hype-vault-config'

const onMainnet = (chain: unknown) => typeof chain === 'string' && chain.toLowerCase() === ELYSIUM_CHAIN_ID
const firstAddress = (accounts: unknown) => {
  const address = Array.isArray(accounts) ? accounts[0] : undefined
  return typeof address === 'string' && /^0x[0-9a-f]{40}$/i.test(address) ? address.toLowerCase() : null
}
const errorCodes = (error: unknown) => {
  const details = error as { code?: unknown; data?: { originalError?: { code?: unknown } } } | null
  return [details?.code, details?.data?.originalError?.code].map(code => String(code ?? ''))
}

export function openVaultWallet(provider: Provider, isCurrent: () => boolean) {
  let phase: 'idle' | 'switch' | 'accounts' = 'idle'
  let observedAddress: string | null = null
  const current = () => {
    if (!isCurrent()) throw new Error('Wallet or network changed. Reconnect on Elysium Mainnet.')
  }
  const request = async (method: string, params?: unknown[]) => {
    current()
    const result = await provider.request({ method, params })
    current()
    return result
  }
  const switchNetwork = () => request('wallet_switchEthereumChain', [{ chainId: ELYSIUM_CHAIN_ID }])
  return {
    acceptChain: (chain: unknown) => phase === 'switch' && onMainnet(chain),
    acceptAccounts: (accounts: unknown) => {
      const address = firstAddress(accounts)
      if (phase !== 'accounts' || !address || (observedAddress && address !== observedAddress)) return false
      observedAddress = address
      return true
    },
    async connect() {
      try {
        if (!onMainnet(await request('eth_chainId'))) {
          phase = 'switch'
          try { await switchNetwork() }
          catch (error) {
            current()
            const codes = errorCodes(error)
            if (codes.includes('4001') || !codes.includes('4902')) throw error
            await request('wallet_addEthereumChain', [{
              chainId: ELYSIUM_CHAIN_ID, chainName: 'Elysium Mainnet',
              rpcUrls: [HYPE_RPC], nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
            }])
            if (!onMainnet(await request('eth_chainId'))) await switchNetwork()
          }
          if (!onMainnet(await request('eth_chainId'))) throw new Error('Select Elysium Mainnet (99901) in your wallet.')
        }
        phase = 'accounts'
        const address = firstAddress(await request('eth_accounts')) ?? firstAddress(await request('eth_requestAccounts'))
        phase = 'idle'
        if (!address) throw new Error('No account is connected.')
        if ((observedAddress && address !== observedAddress) || await readMarketWallet(provider) !== address) {
          throw new Error('Wallet or network changed. Reconnect on Elysium Mainnet.')
        }
        current()
        return address
      } catch (error) {
        const codes = errorCodes(error)
        if (codes.includes('4001')) throw new Error('Wallet connection cancelled. Try again when you’re ready.')
        if (codes.includes('4200') || codes.includes('4901') || codes.includes('-32601')) {
          throw new Error('This wallet couldn’t switch to Elysium Mainnet (99901).')
        }
        if (error instanceof Error) throw error
        throw new Error('Could not connect to Elysium Mainnet (99901). Check your wallet and try again.')
      } finally {
        phase = 'idle'
      }
    },
  }
}
