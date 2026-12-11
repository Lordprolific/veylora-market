import { isVaultPaymentAsset } from '../src/lib/vault-payment-assets.js'

export function hostedTestnetVaultAsset(env = process.env) {
  const asset = env.TESTNET_VAULT_ASSET ?? 'HYPE'
  if (!isVaultPaymentAsset(asset)) throw new Error('Unknown test Vault asset.')
  const namespaced = env.TESTNET_VAULT_NAMESPACE === 'usdc' && (env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview')
  if (asset === 'USDC' && !namespaced && (env.VERCEL_ENV !== 'preview' || env.USDC_VAULT_PREVIEW !== 'true')) {
    throw new Error('USDC Vault requires its own isolated preview.')
  }
  return asset
}
