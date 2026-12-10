import { isVaultPaymentAsset } from '../src/lib/vault-payment-assets.js'

export function hostedTestnetVaultAsset(env = process.env) {
  const asset = env.TESTNET_VAULT_ASSET ?? 'HYPE'
  if (!isVaultPaymentAsset(asset)) throw new Error('Unknown test Vault asset.')
  if (asset === 'USDC' && (env.VERCEL_ENV !== 'preview' || env.USDC_VAULT_PREVIEW !== 'true')) {
    throw new Error('USDC Vault requires its own isolated preview.')
  }
  return asset
}
