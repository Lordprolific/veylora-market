import type { Hex } from 'viem'
import type { VaultJournal } from './hype-vault-storage'

// Only a receive can be rechecked without a receipt. The input can be spent
// once and every possible output must stay in the encrypted local journal.
export async function inspectClaim(
  journal: VaultJournal, asset: string, height: bigint,
  read: (fn: 'isSpent' | 'commitmentSeen', key: Hex, block: bigint) => Promise<boolean>
) {
  const op = journal.operation
  if (op?.kind !== 'receive' || op.hash || !op.input || !op.target || height < 2n) return 'pending'
  const { input, target } = op
  if (!journal.notes.some(n => n.commitment === target && n.asset.toLowerCase() === asset.toLowerCase())) return 'pending'
  const at = async (block: bigint) => {
    const [spent, seen] = await Promise.all([read('isSpent', input, block), read('commitmentSeen', target, block)])
    if (spent === true && seen === true) return 'received'
    if (spent === true && seen === false) return 'spent'
    if (spent === false && seen === false) return 'unsettled'
    return 'pending'
  }
  const previous = await at(height - 1n)
  if (previous === 'pending' || previous !== await at(height)) return 'pending'
  // Invoice collection runs automatically. Never permit a background retry
  // when the original submission may still be in flight.
  if (previous === 'unsettled' && op.paymentKind === 'invoice') return 'pending'
  return previous
}
