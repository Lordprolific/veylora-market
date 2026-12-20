import type { VaultPaymentAsset } from './vault-payment-assets'
export const usdcVaultPath = '/usdc/vault'
export const isUsdcVaultPath = (path: string) => /^\/usdc\/(?:vault|invoice|claim|giveaway)\/?$/.test(path)
export function pageAsset(path = typeof window === 'undefined' ? '' : window.location.pathname): VaultPaymentAsset {
  if (isUsdcVaultPath(path)) return 'USDC'
  if (/^\/veylora\/(?:vault|invoice|claim|giveaway)\/?$/.test(path)) return 'VEYLORA'
  return 'HYPE'
}
export const assetPrefix = (asset: VaultPaymentAsset = pageAsset()) => asset === 'HYPE' ? '' : '/' + asset.toLowerCase()
export const isUsdcVaultPage = () => pageAsset() === 'USDC'
export const testnetVaultApi = (endpoint: 'hype-relay' | 'hype-relay-pass' | 'hype-inbox' | 'hype-claim-link', asset = pageAsset()) =>
  '/api/' + endpoint + (asset === 'HYPE' ? '' : '?vault=' + asset.toLowerCase())
export const usdcVaultNavigationEnabled = true
