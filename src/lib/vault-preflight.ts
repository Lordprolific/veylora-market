import type { Address, Hex } from 'viem'
import type { buildShieldBoundIntent } from '@gloamtrade/sdk'
import type { VaultJournal } from './hype-vault-storage'
import { vaultPaymentAssets, type VaultPaymentAsset } from './vault-payment-assets.ts'

type Deposit = Awaited<ReturnType<typeof buildShieldBoundIntent>>

// Compare the SDK's unsigned submission with the reviewed payment before
// requesting any allowance. The SDK and pool still perform proof verification.
export function reviewedDeposit(intent: Deposit, chainId: number, pool: Address, symbol: VaultPaymentAsset, units: bigint) {
  const { address, maxAmount } = vaultPaymentAssets[symbol]
  const { exec, note, plan } = intent
  const [token, amount, commitment, proof] = exec.args
  if (intent.intent !== 'shield' || intent.chainId !== chainId ||
      exec.poolAddress.toLowerCase() !== pool.toLowerCase() || exec.fn !== 'shieldBound' ||
      units <= 0n || units > maxAmount || plan.amountWei !== units ||
      exec.valueWei !== (symbol === 'HYPE' ? units : 0n) ||
      exec.args.length !== 4 || typeof token !== 'string' || token.toLowerCase() !== address ||
      amount !== units || commitment !== note.commitment ||
      ![note.secret, note.nullifier, note.commitment].every(x => /^0x[0-9a-f]{64}$/i.test(x) && BigInt(x) !== 0n) ||
      typeof proof !== 'string' || proof.length % 2 || !/^0x[0-9a-f]+$/i.test(proof)) {
    throw Error('The Vault deposit does not match your review. No approval or deposit was requested.')
  }
  return [address, units, note.commitment, proof as Hex] as const
}

// Compare the same JSON representation used by the encrypted journal.
// Never log or echo either copy. A failed read must not overwrite recovery data.
export async function confirmPendingJournal(store: { load(): Promise<VaultJournal | null> }, journal: VaultJournal) {
  const saved = await store.load().catch(() => null)
  if (!journal.operation || !saved || JSON.stringify(saved) !== JSON.stringify(journal)) {
    throw Error('Could not verify the saved Vault record. Submission stopped. Keep site data and check your Vault before retrying.')
  }
}
