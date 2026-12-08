import type { GloamIntent } from '@gloamtrade/sdk'
import { isHex, parseAbi, type Address, type Hex } from 'viem'

export const giveawayTransferAbi = parseAbi([
  'function transfer(bytes proof,bytes32 root,bytes32 nullifier,bytes32[2] newCommitments)',
])
type TransferArgs = readonly [Hex, Hex, Hex, readonly [Hex, Hex]]
const testnet = 99801
function exactHex(value: unknown, bytes: number): value is Hex {
  return typeof value === 'string' && value.length === 2 + bytes * 2 && isHex(value, { strict: true })
}

export function giveawayTransferArgs(intent: GloamIntent, pool: Address): TransferArgs {
  const exec = intent.exec
  if (intent.intent !== 'private_send' || intent.chainId !== testnet || !exec ||
      exec.poolAddress.toLowerCase() !== pool.toLowerCase() || exec.fn !== 'transfer' ||
      exec.valueWei !== 0n || exec.args.length !== 4) {
    throw new Error('This giveaway is not for the configured testnet Vault. No transaction was sent.')
  }
  const [proof, root, nullifier, commitments] = exec.args
  if (!exactHex(proof, 256) || !exactHex(root, 32) || !exactHex(nullifier, 32) ||
      !Array.isArray(commitments) || commitments.length !== 2 ||
      !exactHex(commitments[0], 32) || !exactHex(commitments[1], 32)) {
    throw new Error('The giveaway proof could not be prepared. No transaction was sent.')
  }
  return [proof, root, nullifier, [commitments[0], commitments[1]]]
}

export function wasWalletCancellation(error: unknown) {
  let cause: unknown = error
  for (let i = 0; i < 6 && typeof cause === 'object' && cause !== null; i++) {
    if ('code' in cause && cause.code === 4001) return true
    cause = 'cause' in cause ? cause.cause : null
  }
  return false
}

/** Persist the notes and claim link before approval, but publish only after a verified receipt. */
export async function createGiveawayWithWallet(options: {
  simulate: () => Promise<unknown>
  checkWallet: () => Promise<void>
  persist: () => Promise<void>
  submit: () => Promise<Hex>
  cancel: () => Promise<void>
  confirm: (hash: Hex) => Promise<void>
}) {
  await options.simulate()
  await options.checkWallet()
  await options.persist()
  let hash: Hex
  try {
    hash = await options.submit()
  } catch (error) {
    if (wasWalletCancellation(error)) {
      await options.cancel()
      throw new Error('Giveaway cancelled in your wallet. No giveaway was created.')
    }
    throw new Error('The wallet did not confirm submission. Do not retry until it has been checked.')
  }
  if (!exactHex(hash, 32)) throw new Error('The wallet did not return a valid transaction hash. Check before retrying.')
  await options.confirm(hash)
}
