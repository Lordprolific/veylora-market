import { isUsdcVaultPage, testnetVaultApi } from './testnet-vault-route'
import type { VaultPaymentAsset } from './vault-payment-assets'
export const ELYSIUM_MAINNET_CHAIN_ID = 99901
export const HYPE_RPC = 'https://rpc.elysium.kinetiq.xyz'
export type HypeVaultConfig = {
  pool: `0x${string}`
  codeHash: `0x${string}`
  block: bigint
  relay: string
  hosted: boolean
  asset?: VaultPaymentAsset
}

export function readHypeVaultConfig(): HypeVaultConfig {
  return {
    pool: '0x10c4b04c78c9d4713877f36f0ded13ac61f487e1',
    codeHash: '0x6c08d853f894304930eb234dac17256cdbe0bf1141c3c0df2ef61690603c629d',
    block: 20559329n, relay: testnetVaultApi('hype-relay'), hosted: true,
    asset: isUsdcVaultPage() ? 'USDC' : 'HYPE',
  }
}
