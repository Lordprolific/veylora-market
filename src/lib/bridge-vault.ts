import { formatEther, type Address, type Hash } from 'viem'
import { trackNativeBridge, validSourceHash, type BridgeResult } from './elysium-bridge-tracker.ts'
import { vaultPaymentAssets } from './vault-payment-assets.ts'

export function vaultFundingLimit(delivered: bigint) {
  return delivered < vaultPaymentAssets.HYPE.maxAmount ? delivered : vaultPaymentAssets.HYPE.maxAmount
}

// Recheck both public receipts under the same lock as the encrypted Vault journal.
// A source hash is a local duplicate guard, never an authority to spend.
export async function verifyFunding(source: Hash, account: Address, amount: bigint,
  used: readonly Hash[], lookup: (source: Hash) => Promise<BridgeResult> = trackNativeBridge) {
  if (!validSourceHash(source) || amount <= 0n) throw Error('Invalid bridge deposit.')
  if (used.some(hash => hash.toLowerCase() === source.toLowerCase()))
    throw Error('This transfer already funded your Vault in this browser. Check your Vault balance.')
  const result = await lookup(source)
  if (result.state !== 'wallet-confirmed') throw Error('Check both bridge receipts again before depositing.')
  const { sender, recipient, amount: delivered } = result.deposit
  if ([sender,recipient].some(address => address.toLowerCase() !== account.toLowerCase()))
    throw Error('Connect the same account that bridged and received this HYPE.')
  const limit = vaultFundingLimit(delivered)
  if (amount > limit) throw Error('Deposit up to ' + formatEther(limit) + ' HYPE from this transfer.')
}
