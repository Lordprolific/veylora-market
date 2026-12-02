export const elysium = {
  chainId: '0x185d9',
  chainName: 'Elysium Testnet',
  nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
  rpcUrls: ['https://testnet-rpc.elysium.kinetiq.xyz'],
}

export interface WalletProvider {
  request(input: { method: string; params?: unknown[] }): Promise<unknown>
}

export async function selectElysium(wallet: WalletProvider) {
  if (await wallet.request({ method: 'eth_chainId' }) !== elysium.chainId) {
    try {
      await wallet.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: elysium.chainId }] })
    } catch (error) {
      if ((error as { code?: number })?.code !== 4902) throw error
      await wallet.request({ method: 'wallet_addEthereumChain', params: [elysium] })
      await wallet.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: elysium.chainId }] })
    }
  }
  if (await wallet.request({ method: 'eth_chainId' }) !== elysium.chainId) {
    throw new Error('Select Elysium Testnet (99801) in your wallet.')
  }
}

export function browserWallet() {
  const wallet = (window as Window & { ethereum?: WalletProvider }).ethereum
  if (!wallet) throw new Error('Open Veylora in an Ethereum-compatible wallet browser or enable your browser wallet.')
  return wallet
}
