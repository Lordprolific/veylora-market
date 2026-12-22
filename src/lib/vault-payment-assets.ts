// Asset identifiers are not inferred from input strings, decimals, or a wallet.
// This registry is Elysium Mainnet only; adding an entry does not enable it.
export const vaultPaymentAssets = {
  HYPE: { address: '0x0000000000000000000000000000000000000000', decimals: 18, maxAmount: 100000000000000000n },
  // Token supply bounds the parser. Live pool limits are checked separately before approval.
  VEYLORA: { address: '0xdc81d7174281d124613b2f3add080077f776575d', decimals: 18, maxAmount: 1_000_000_000n * 10n ** 18n },
  USDC: { address: '0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65', decimals: 6, maxAmount: 500_000_000n },
} as const

export type VaultPaymentAsset = keyof typeof vaultPaymentAssets

export function isVaultPaymentAsset(value: unknown): value is VaultPaymentAsset {
  return value === 'HYPE' || value === 'USDC' || value === 'VEYLORA'
}

export function parseVaultPaymentAmount(value: string, asset: VaultPaymentAsset): { units: bigint; canonical: string } {
  const { decimals, maxAmount } = vaultPaymentAssets[asset]
  if (!/^\d{1,10}(?:\.\d+)?$/.test(value) || (asset !== 'VEYLORA' && value.split('.')[0].length > 8)) throw new Error('Enter a valid mainnet payment amount.')
  const [integer, fraction = ''] = value.split('.')
  if (fraction.length > decimals) throw new Error('Amount has too many decimal places for ' + asset + '.')
  const units = BigInt(integer) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0'))
  if (units < 1n || units > maxAmount) {
    const scale = 10n ** BigInt(decimals)
    const limit = String(maxAmount / scale) + (maxAmount % scale ? '.' + String(maxAmount % scale).padStart(decimals, '0').replace(/0+$/, '') : '')
    throw new Error('Enter an amount above zero, up to ' + limit + ' ' + asset + '.')
  }
  const trimmed = fraction.replace(/0+$/, '')
  return { units, canonical: String(BigInt(integer)) + (trimmed ? '.' + trimmed : '') }
}

export function depositCapacity(cap: { on: boolean; perDeposit: bigint; room: bigint }, asset: VaultPaymentAsset) {
  if (cap.on !== true || typeof cap.perDeposit !== 'bigint' || typeof cap.room !== 'bigint' ||
      cap.perDeposit <= 0n || cap.room <= 0n) return 0n
  const available = cap.perDeposit < cap.room ? cap.perDeposit : cap.room
  const maximum = vaultPaymentAssets[asset].maxAmount
  return available < maximum ? available : maximum
}
