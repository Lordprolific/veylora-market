/** HYPE is the unversioned legacy Vault. Only explicit new routes select USDC. */
export const usdcVaultPath = '/usdc/vault'
export const isUsdcVaultPath = (path: string) => /^\/usdc\/(?:vault|claim|giveaway)\/?$/.test(path)
export const isUsdcVaultPage = () => typeof window !== 'undefined' && isUsdcVaultPath(window.location.pathname)
export const testnetVaultApi = (endpoint: 'hype-relay' | 'hype-relay-pass' | 'hype-inbox' | 'hype-claim-link') =>
  '/api/' + endpoint + (isUsdcVaultPage() ? '?vault=usdc' : '')
export const usdcVaultNavigationEnabled = import.meta.env?.VITE_USDC_VAULT_NAMESPACE_ENABLED === 'true'
