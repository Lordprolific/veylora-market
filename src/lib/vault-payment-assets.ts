// Asset identifiers are not inferred from input strings, decimals, or a wallet.
// This registry is Elysium Mainnet only; adding an entry does not enable it.
export const vaultPaymentAssets = {
  HYPE: { address: '0x0000000000000000000000000000000000000000', decimals: 18, maxInvoice: 100000000000000000n },
  USDC: { address: '0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65', decimals: 6, maxInvoice: 1000000n },
} as const

export type VaultPaymentAsset = keyof typeof vaultPaymentAssets

export function isVaultPaymentAsset(value: unknown): value is VaultPaymentAsset {
  return value === 'HYPE' || value === 'USDC'
}

export function parseVaultPaymentAmount(value: string, asset: VaultPaymentAsset): { units: bigint; canonical: string } {
  const { decimals, maxInvoice } = vaultPaymentAssets[asset]
  if (!/^\d{1,8}(?:\.\d+)?$/.test(value)) throw new Error('Enter a valid mainnet payment amount.')
  const [integer, fraction = ''] = value.split('.')
  if (fraction.length > decimals) throw new Error('Amount has too many decimal places for ' + asset + '.')
  const units = BigInt(integer) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0'))
  if (units < 1n || units > maxInvoice) {
    throw new Error('Enter a preview amount above zero, up to ' + (asset === 'HYPE' ? '0.1 HYPE.' : '1 USDC.'))
  }
  const trimmed = fraction.replace(/0+$/, '')
  return { units, canonical: String(BigInt(integer)) + (trimmed ? '.' + trimmed : '') }
}
