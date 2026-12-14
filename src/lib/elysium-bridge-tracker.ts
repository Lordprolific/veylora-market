import { publicRpc, readFailure } from './public-rpc.ts'
import { concatHex, decodeEventLog, encodeFunctionData, getAddress, isAddress, keccak256, numberToHex, parseAbi, sliceHex, toRlp } from 'viem'
import type { Address, Hash, Hex } from 'viem'

export const TESTNET_BRIDGE_URL = 'https://elysium.kinetiq.xyz/bridge/'
export const TARGET_EXPLORER = 'https://elysium.kinetiq.xyz/explorer/tx/'
export const SOURCE_CHAIN = 999
export const TARGET_CHAIN = 99901

// Verified via HyperEVM bridge.rollup(), rollup.chainId(), inbox() and outbox().
export const INBOX = '0xce59f8B65ad41C9DAE4c07A0571a39824bD92cff'
export const BRIDGE = '0x503D572157113fAaaD4DbeD2647Bb10b949216B6'
export const OUTBOX = '0xeC6B106DfA14428FE5Eec2a4065a7be599f02728'
const ARBSYS = '0x0000000000000000000000000000000000000064'
const withdrawalAbi = parseAbi([
  'event L2ToL1Tx(address caller, address indexed destination, uint256 indexed hash, uint256 indexed position, uint256 arbBlockNum, uint256 ethBlockNum, uint256 timestamp, uint256 callvalue, bytes data)',
  'function isSpent(uint256 index) view returns (bool)',
  'function bridge() view returns (address)',
  'function allowedOutboxes(address outbox) view returns (bool)',
])
const PARENT_RPC = 'https://rpc.hyperliquid.xyz/evm'
const CHILD_RPC = 'https://rpc.elysium.kinetiq.xyz'
const NATIVE_DEPOSIT_KIND = 12

const abi = parseAbi([
  'event InboxMessageDelivered(uint256 indexed messageNum, bytes data)',
  'event MessageDelivered(uint256 indexed messageIndex, bytes32 indexed beforeInboxAcc, address inbox, uint8 kind, address sender, bytes32 messageDataHash, uint256 baseFeeL1, uint64 timestamp)',
])

type RpcLog = { address: Address; data: Hex; topics: [Hex, ...Hex[]] }
type RpcReceipt = { transactionHash: Hash; status: Hex; logs: RpcLog[] }
type ChildTransaction = { hash: Hash; type: Hex; from: Address; to: Address; value: Hex }

type Candidate = { childHash: Hash; sender: Address; recipient: Address; amount: bigint }
export type BridgeResult =
  | { state: 'source-pending' | 'source-failed' | 'unsupported' | 'unavailable' }
  | { state: 'withdrawal-pending' | 'withdrawal-claimed'; withdrawal: { position: bigint; recipient: Address; amount: bigint } }
  | { state: 'destination-pending' | 'destination-failed' | 'wallet-confirmed'; deposit: Candidate }

export function validSourceHash(value: string): value is Hash {
  return /^0x[a-f0-9]{64}$/i.test(value) && value.startsWith('0x')
}

function lowerEqual(a: unknown, b: string) {
  return typeof a === 'string' && a.toLowerCase() === b.toLowerCase()
}

// Matches Arbitrum SDK EthDepositMessage.calculateDepositTxId and Nitro's
// typed DepositTx encoding. Request IDs are fixed-width, value and chain minimal.
export function nativeDepositHash(messageNumber: bigint, sender: Address, recipient: Address, amount: bigint): Hash {
  return keccak256(concatHex(['0x64', toRlp([
    numberToHex(TARGET_CHAIN), numberToHex(messageNumber, { size: 32 }), sender, recipient, numberToHex(amount),
  ])]))
}

export function readNativeDeposit(logs: RpcLog[]): Candidate | null {
  const inboxMessages = new Map<bigint, Hex[]>()
  const bridgeMessages: { index: bigint; sender: Address; dataHash: Hash }[] = []

  for (const log of logs) {
    const inbox = lowerEqual(log.address, INBOX)
    const bridge = lowerEqual(log.address, BRIDGE)
    if (!inbox && !bridge) continue
    try {
      const event = decodeEventLog({ abi, data: log.data, topics: log.topics })
      if (inbox && event.eventName === 'InboxMessageDelivered') {
        const { messageNum, data } = event.args
        // Arbitrum packs a 20-byte destination followed by the 32-byte native value.
        if (data.length === 106) inboxMessages.set(messageNum, [...(inboxMessages.get(messageNum) ?? []), data])
      } else if (bridge && event.eventName === 'MessageDelivered') {
        const { messageIndex, sender, inbox: linkedInbox, kind, messageDataHash } = event.args
        if (kind === NATIVE_DEPOSIT_KIND && lowerEqual(linkedInbox, INBOX)) {
          bridgeMessages.push({ index: messageIndex, sender, dataHash: messageDataHash })
        }
      }
    } catch { /* Other events or malformed logs cannot establish a deposit. */ }
  }

  if (bridgeMessages.length !== 1) return null
  const deposits: Candidate[] = []
  for (const { index, sender, dataHash } of bridgeMessages) {
    const candidates = inboxMessages.get(index) ?? []
    if (candidates.length !== 1) continue
    const [data] = candidates
    if (!lowerEqual(keccak256(data), dataHash)) continue
    const recipient = getAddress(sliceHex(data, 0, 20))
    const amount = BigInt(sliceHex(data, 20, 52))
    if (amount <= 0n) continue
    deposits.push({ childHash: nativeDepositHash(index, sender, recipient, amount), sender, recipient, amount })
  }
  // Do not pick a recipient or amount on the user's behalf in a batched receipt.
  return deposits.length === 1 ? deposits[0] : null
}

type Rpc = <T>(url: string, method: string, params: unknown[]) => Promise<T>

const backup = 'https://hyperliquid.drpc.org'
// A bridge receipt must belong to the exact request sent to the selected network.
const bridgeFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init)
  if (response.ok) {
    const body = await response.clone().json()
    const id = JSON.parse(String(init?.body)).id
    if (body?.id !== id || (!body.error && !Object.prototype.hasOwnProperty.call(body, 'result'))) {
      throw new Error('Unexpected bridge response.')
    }
  }
  return response
}
const readers = new Map([PARENT_RPC, CHILD_RPC, backup].map(url => [url, publicRpc(url, 12_000, bridgeFetch)({}).request]))
const singleRead: Rpc = async <T,>(url: string, method: string, params: unknown[]) => {
  const request = readers.get(url)
  if (!request) throw new Error('Unexpected bridge network.')
  return await request({ method, params }) as T
}

export const rpcRequest: Rpc = async <T,>(url: string, method: string, params: unknown[]) => {
  try { return await singleRead<T>(url,method,params) }
  catch (error) {
    const kind = readFailure(error)
    if (url !== PARENT_RPC || !kind || kind === 'failed') throw error
    await checkNetwork(singleRead, backup, SOURCE_CHAIN)
    return singleRead<T>(backup,method,params)
  }
}

async function checkNetwork(rpc: Rpc, url: string, id: number) {
  const chain = await rpc<Hex>(url, 'eth_chainId', [])
  if (BigInt(chain) !== BigInt(id)) throw new Error('Wrong RPC network')
}

export async function trackNativeBridge(sourceHash: Hash, rpc: Rpc = rpcRequest): Promise<BridgeResult> {
  if (!validSourceHash(sourceHash)) return { state: 'unsupported' }
  try {
    await checkNetwork(rpc, PARENT_RPC, SOURCE_CHAIN)
    const source = await rpc<RpcReceipt | null>(PARENT_RPC, 'eth_getTransactionReceipt', [sourceHash])
    if (!source) return { state: 'source-pending' }
    if (!lowerEqual(source.transactionHash, sourceHash)) return { state: 'unavailable' }
    if (source.status === '0x0') return { state: 'source-failed' }
    if (source.status !== '0x1') return { state: 'unavailable' }

    const deposit = readNativeDeposit(source.logs)
    if (!deposit) return { state: 'unsupported' }

    await checkNetwork(rpc, CHILD_RPC, TARGET_CHAIN)
    const receipt = await rpc<RpcReceipt | null>(CHILD_RPC, 'eth_getTransactionReceipt', [deposit.childHash])
    if (!receipt) return { state: 'destination-pending', deposit }
    if (!lowerEqual(receipt.transactionHash, deposit.childHash)) return { state: 'unavailable' }
    if (receipt.status === '0x0') return { state: 'destination-failed', deposit }
    if (receipt.status !== '0x1') return { state: 'unavailable' }

    const tx = await rpc<ChildTransaction | null>(CHILD_RPC, 'eth_getTransactionByHash', [deposit.childHash])
    if (!tx) return { state: 'destination-pending', deposit }
    if (!lowerEqual(tx.hash, deposit.childHash) || tx.type !== '0x64'
      || !isAddress(tx.from, { strict: false }) || !lowerEqual(tx.from, deposit.sender)
      || !isAddress(tx.to, { strict: false }) || !lowerEqual(tx.to, deposit.recipient)
      || BigInt(tx.value) !== deposit.amount) return { state: 'unavailable' }

    return { state: 'wallet-confirmed', deposit }
  } catch {
    // Rate limits and outages are not proof of missing, failed, or confirmed settlement.
    return { state: 'unavailable' }
  }
}

export async function trackNativeWithdrawal(sourceHash: Hash, rpc: Rpc = rpcRequest): Promise<BridgeResult> {
  if (!validSourceHash(sourceHash)) return { state: 'unsupported' }
  try {
    await checkNetwork(rpc, CHILD_RPC, TARGET_CHAIN)
    const receipt = await rpc<RpcReceipt | null>(CHILD_RPC, 'eth_getTransactionReceipt', [sourceHash])
    if (!receipt) return { state: 'source-pending' }
    if (!lowerEqual(receipt.transactionHash, sourceHash)) return { state: 'unavailable' }
    if (receipt.status === '0x0') return { state: 'source-failed' }
    if (receipt.status !== '0x1') return { state: 'unavailable' }
    const messages = receipt.logs.flatMap(log => {
      if (!lowerEqual(log.address, ARBSYS)) return []
      try {
        const event = decodeEventLog({ abi: withdrawalAbi, data: log.data, topics: log.topics, strict: true })
        return event.eventName === 'L2ToL1Tx' ? [event.args] : []
      } catch { return [] }
    })
    if (messages.length !== 1) return { state: 'unsupported' }
    const { destination, position, callvalue, data } = messages[0]
    if (callvalue <= 0n || data !== '0x' || /^0x0{40}$/.test(destination)) return { state: 'unsupported' }
    await checkNetwork(rpc, PARENT_RPC, SOURCE_CHAIN)
    const call = (to: Address, input: Hex) => rpc<Hex>(PARENT_RPC, 'eth_call', [{ to, data: input }, 'latest'])
    const [paired, active, spent] = await Promise.all([
      call(OUTBOX, encodeFunctionData({ abi: withdrawalAbi, functionName: 'bridge' })),
      call(BRIDGE, encodeFunctionData({ abi: withdrawalAbi, functionName: 'allowedOutboxes', args: [OUTBOX] })),
      call(OUTBOX, encodeFunctionData({ abi: withdrawalAbi, functionName: 'isSpent', args: [position] })),
    ])
    if (!lowerEqual(paired, numberToHex(BigInt(BRIDGE), { size: 32 })) || active !== numberToHex(1, { size: 32 })
      || (spent !== numberToHex(0, { size: 32 }) && spent !== numberToHex(1, { size: 32 }))) return { state: 'unavailable' }
    return {
      state: BigInt(spent) === 1n ? 'withdrawal-claimed' : 'withdrawal-pending',
      withdrawal: { position, recipient: destination, amount: callvalue },
    }
  } catch { return { state: 'unavailable' } }
}

const POLL_INTERVAL_MS = 15_000
const POLL_ATTEMPTS = 8
type Cancel = () => void
type PollOptions = {
  lookup?: (hash: Hash) => Promise<BridgeResult>
  schedule?: (run: () => void, ms: number) => Cancel
}

function schedulePoll(run: () => void, ms: number): Cancel {
  const timer = setTimeout(run, ms)
  return () => clearTimeout(timer)
}

/**
 * Read-only tracking window. Checks at t=0 through at least t=105 s, counting
 * from one completed attempt to the next. A new invocation starts a fresh
 * window; neither timeout nor retry submits a transaction.
 */
export function pollNativeBridge(
  hash: Hash,
  onCheck: (result: BridgeResult, automaticCheckQueued: boolean) => void,
  { lookup = trackNativeBridge, schedule = schedulePoll }: PollOptions = {},
): Cancel {
  let cancelled = false
  let cancelScheduled: Cancel | undefined
  let attempts = 0
  async function check() {
    if (cancelled) return
    let result: BridgeResult
    try {
      result = await lookup(hash)
    } catch {
      result = { state: 'unavailable' }
    }
    if (cancelled) return
    attempts += 1
    const retryable = result.state === 'source-pending' || result.state === 'destination-pending' || result.state === 'unavailable'
    const retry = retryable && attempts < POLL_ATTEMPTS
    onCheck(result, retry)
    if (retry && !cancelled) cancelScheduled = schedule(() => void check(), POLL_INTERVAL_MS)
  }
  void check()
  return () => {
    cancelled = true
    cancelScheduled?.()
  }
}
