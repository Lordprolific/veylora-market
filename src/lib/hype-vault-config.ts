import { isUsdcVaultPage, testnetVaultApi } from './testnet-vault-route'
import { isVaultPaymentAsset, type VaultPaymentAsset } from './vault-payment-assets'
// The production build stays read-only until a specific Veylora testnet deployment
// and relay are both verified. Never infer a pool from the chain or default to mainnet.
export const HYPE_TEST_CHAIN_ID = 99801
const defaultTestRpc = 'https://testnet-rpc.elysium.kinetiq.xyz'
const configuredRpc = String(import.meta.env.VITE_HYPE_TESTNET_RPC_URL ?? '')
export const HYPE_RPC = /^https:\/\/[^/?#@\s]+(?:\/[^?#@\s]*)?$/.test(configuredRpc) ? configuredRpc : defaultTestRpc

export type HypeVaultConfig = {
  pool: `0x${string}`
  codeHash: `0x${string}`
  block: bigint
  relay: string
  hosted: boolean
  asset?: VaultPaymentAsset
}

export function readHypeVaultConfig(env = import.meta.env): HypeVaultConfig | null {
  if (isUsdcVaultPage()) {
    if (env.VITE_USDC_VAULT_NAMESPACE_ENABLED !== 'true') return null
    const pool = String(env.VITE_USDC_TESTNET_VAULT_ADDRESS ?? '')
    const codeHash = String(env.VITE_USDC_TESTNET_VAULT_CODE_HASH ?? '')
    const block = String(env.VITE_USDC_TESTNET_VAULT_BLOCK ?? '')
    if (!/^0x[\da-f]{40}$/i.test(pool) || /^0x0+$/i.test(pool) ||
      !/^0x[\da-f]{64}$/i.test(codeHash) || /^0x0+$/i.test(codeHash) || !/^[1-9]\d{0,12}$/.test(block)) return null
    return {pool:pool as `0x${string}`,codeHash:codeHash as `0x${string}`,block:BigInt(block),relay:testnetVaultApi('hype-relay'),hosted:true,asset:'USDC'}
  }
  if (env.VITE_HYPE_VAULT_ENABLED !== 'true') return null
  const asset = env.VITE_TESTNET_VAULT_ASSET ?? 'HYPE'
  if (!isVaultPaymentAsset(asset) || (asset === 'USDC' && env.VITE_USDC_VAULT_PREVIEW !== 'true')) return null
  const pool = String(env.VITE_HYPE_VAULT_ADDRESS ?? '')
  const codeHash = String(env.VITE_HYPE_VAULT_CODE_HASH ?? '')
  const block = String(env.VITE_HYPE_VAULT_BLOCK ?? '')
  const relay = String(env.VITE_HYPE_RELAY_URL ?? '')
  if (!/^0x[\da-f]{40}$/i.test(pool) || /^0x0+$/i.test(pool) ||
    !/^0x[\da-f]{64}$/i.test(codeHash) || /^0x0+$/i.test(codeHash) || !/^[1-9]\d{0,12}$/.test(block)) return null
  try {
    if (relay === '/api/hype-relay') return { pool: pool as HypeVaultConfig['pool'], codeHash: codeHash as HypeVaultConfig['codeHash'], block: BigInt(block), relay, hosted: true, asset }
    const url = new URL(relay)
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null
    return { pool: pool as HypeVaultConfig['pool'], codeHash: codeHash as HypeVaultConfig['codeHash'], block: BigInt(block), relay: url.href, hosted: false, asset }
  } catch { return null }
}
