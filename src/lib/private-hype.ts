import { deploymentFor, elysiumTestnet, FIELD_SIZE, noteCommitment, parseCloakAddress, shieldedPoolAbi } from '@cloakely/sdk'
import { createPublicClient, decodeFunctionData, hexToBigInt, http, parseEventLogs, type Hex } from 'viem'

export const cloak = deploymentFor(elysiumTestnet.id)
export const paymentConfirmations = 3
export const transactionHash = /^0x[0-9a-f]{64}$/i
export const noteOpening = /^0x[0-9a-f]{64}$/i

export function readCloakAddress(address: string) {
  const recipient = parseCloakAddress(address)
  if (recipient.pubKey === 0n || !recipient.encPub.some(Boolean)) throw new Error('Invalid Cloak receiving address.')
  return recipient
}

export function hypeWei(amount: string) {
  if (!/^\d{1,12}(\.\d{1,8})?$/.test(amount)) throw new Error('Enter an amount with up to eight decimal places.')
  const [whole, decimals = ''] = amount.split('.')
  const wei = BigInt(whole + decimals.padEnd(18, '0'))
  if (wei === 0n) throw new Error('Enter an amount greater than zero.')
  return wei
}

export function paymentClient(rpc?: string) {
  return createPublicClient({ chain: elysiumTestnet, transport: http(rpc, { timeout: 10_000, retryCount: 0 }) })
}

export type PaymentClient = ReturnType<typeof paymentClient>

export class PaymentEvidenceError extends Error {
  override name = 'PaymentEvidenceError'
}

export async function paymentReceipt(client: PaymentClient, hash: Hex, closesAt: string) {
  if (await client.getChainId() !== elysiumTestnet.id) throw new Error('Settlement RPC returned the wrong chain.')
  const [receipt, tx] = await Promise.all([
    client.getTransactionReceipt({ hash }),
    client.getTransaction({ hash }),
  ])
  if (tx.to?.toLowerCase() !== cloak.hypePool.toLowerCase() || tx.value !== 0n) {
    throw new PaymentEvidenceError('Submit a private send directly to the Cloak HYPE vault.')
  }
  const call = decodeFunctionData({ abi: shieldedPoolAbi, data: tx.input })
  if (call.functionName !== 'transact' || call.args[1].extAmount !== 0n || call.args[1].data !== '0x') {
    throw new PaymentEvidenceError('The transaction is not a private Cloak HYPE send.')
  }
  if (receipt.status !== 'success' || receipt.transactionHash.toLowerCase() !== hash.toLowerCase()) {
    throw new PaymentEvidenceError('The payment transaction did not succeed.')
  }
  const [block, head] = await Promise.all([
    client.getBlock({ blockNumber: receipt.blockNumber }),
    client.getBlockNumber({ cacheTime: 0 }),
  ])
  const confirmations = head - receipt.blockNumber + 1n
  if (block.hash !== receipt.blockHash || confirmations < BigInt(paymentConfirmations)) {
    throw new PaymentEvidenceError('Wait for three Elysium confirmations, then retry.')
  }
  if (Number(block.timestamp) * 1000 < Date.parse(closesAt)) throw new PaymentEvidenceError('The payment predates the RFQ deadline.')
  const logs = receipt.logs.filter(log => !log.removed && log.address.toLowerCase() === cloak.hypePool.toLowerCase())
  if (parseEventLogs({ abi: shieldedPoolAbi, eventName: 'NewNullifier', logs }).length !== 2) {
    throw new PaymentEvidenceError('The transaction did not spend notes in the Cloak HYPE vault.')
  }
  const outputs = parseEventLogs({ abi: shieldedPoolAbi, eventName: 'NewCommitment', logs })
  if (outputs.length !== 2) throw new PaymentEvidenceError('The transaction did not create exactly two Cloak HYPE notes.')
  return { outputs, confirmations: Number(confirmations) }
}

export async function paymentCommitment(recipient: string, amount: string, opening: Hex) {
  const blinding = hexToBigInt(opening)
  if (blinding <= 0n || blinding >= FIELD_SIZE) throw new PaymentEvidenceError('The note opening is invalid.')
  return noteCommitment({ amount: hypeWei(amount), pubKey: readCloakAddress(recipient).pubKey, blinding })
}
