import type { Address, Hex } from 'viem'

export type PendingTestSwap = { data: Hex; value: string; hash?: Hex }
export const publicSwapHash = (value: unknown): value is Hex => typeof value === 'string' && /^0x[\da-f]{64}$/i.test(value)
export const publicSwapMarker = (address: Address) => 'veylora:pending-public-swap:99901:' + address.toLowerCase()
export function pendingTestSwap(storage: Pick<Storage,'getItem'>, address: Address): PendingTestSwap | null {
  const raw = storage.getItem(publicSwapMarker(address))
  if (!raw) return null
  try {
    const row = JSON.parse(raw)
    if (typeof row.data === 'string' && /^0x(?:[\da-f]{2})+$/i.test(row.data) && /^[0-9]+$/.test(row.value) &&
      (row.hash === undefined || publicSwapHash(row.hash))) return row
  } catch { /* No pre-recovery marker was reachable in the quote-only build. */ }
  throw new Error('The previous swap record is unreadable. Check wallet history before trying another swap.')
}

export function matchesPendingTestSwap(row: PendingTestSwap, address: Address, router: Address, tx: {
  hash: Hex; from: Address; to: Address | null; input: Hex; value: bigint
}) {
  return (!row.hash || row.hash.toLowerCase() === tx.hash.toLowerCase()) &&
    tx.from.toLowerCase() === address.toLowerCase() && tx.to?.toLowerCase() === router.toLowerCase() &&
    tx.input.toLowerCase() === row.data.toLowerCase() && tx.value.toString() === row.value
}
