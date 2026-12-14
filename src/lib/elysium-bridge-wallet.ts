import {
  decodeEventLog, decodeFunctionResult, encodeFunctionData, getAddress, isAddress, numberToHex,
  parseAbi, parseEther, type Address, type Hash, type Hex,
} from 'viem'
import type { Provider } from './elysium-market-auth'
import { BRIDGE, INBOX, OUTBOX, SOURCE_CHAIN, TARGET_CHAIN, validSourceHash } from './elysium-bridge-tracker.ts'

export type BridgeDirection = 'deposit' | 'withdraw'
export type TestChain = typeof SOURCE_CHAIN | typeof TARGET_CHAIN
const ARBSYS = '0x0000000000000000000000000000000000000064'
const NODE_INTERFACE = '0x00000000000000000000000000000000000000c8'
const ROLLUP = '0x508C173dFe5F737B3493195Bf785d71fA76fD217'
const TOPICS = '0xfc42829b29c259a7370ab56c8f69fce23b5f351a9ce151da453281993ec0090c'
export const BRIDGE_RPCS: Record<TestChain, string> = {
  999: 'https://rpc.hyperliquid.xyz/evm',
  99901: 'https://rpc.elysium.kinetiq.xyz',
}
const NAMES = { 999: 'HyperEVM Mainnet', 99901: 'Elysium Mainnet' } as const
const abi = parseAbi([
  'function depositEth() payable returns (uint256)',
  'function withdrawEth(address destination) payable returns (uint256)',
  'function bridge() view returns (address)',
  'function latestConfirmed() view returns (bytes32)',
  'function getAssertion(bytes32) view returns (uint64 firstChildBlock,uint64 secondChildBlock,uint64 createdAtBlock,bool isFirstChild,uint8 status,bytes32 configHash)',
  'event AssertionConfirmed(bytes32 indexed assertionHash,bytes32 blockHash,bytes32 sendRoot)',
  'event L2ToL1Tx(address caller,address indexed destination,uint256 indexed hash,uint256 indexed position,uint256 arbBlockNum,uint256 ethBlockNum,uint256 timestamp,uint256 callvalue,bytes data)',
  'function constructOutboxProof(uint64 size,uint64 leaf) view returns (bytes32 send,bytes32 root,bytes32[] proof)',
  'function roots(bytes32 root) view returns (bytes32)',
  'function allowedOutboxes(address outbox) view returns (bool)',
  'function isSpent(uint256 index) view returns (bool)',
  'function executeTransaction(bytes32[] proof,uint256 index,address l2Sender,address to,uint256 l2Block,uint256 l1Block,uint256 l2Timestamp,uint256 value,bytes data)',
])
const word = /^(?:0x)[a-f0-9]{64}$/i
const quantity = /^0x[0-9a-f]+$/i
const lowerEq = (a: unknown, b: string) => typeof a === 'string' && a.toLowerCase() === b.toLowerCase()
export type BridgeRpc = (chain: TestChain, method: string, params?: unknown[]) => Promise<unknown>
const readMethods = new Set(['eth_chainId','eth_estimateGas','eth_gasPrice','eth_getBalance','eth_call','eth_blockNumber','eth_getLogs','eth_getBlockByHash','eth_getTransactionReceipt'])
export const bridgeRpc: BridgeRpc = async (chain, method, params = []) => {
  if (!readMethods.has(method)) throw new Error('Only read-only mainnet RPC calls are allowed here.')
  const paths = chain === SOURCE_CHAIN ? [BRIDGE_RPCS[chain], 'https://hyperliquid.drpc.org'] : [BRIDGE_RPCS[chain]]
  for (const url of paths) {
    try {
      const req = await fetch(url, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(18000), credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error',
      })
      if (!req.ok) continue
      const body = await req.json()
      if (body?.id === 1 && !body.error && Object.prototype.hasOwnProperty.call(body, 'result')) return body.result
    } catch { /* An alternate read-only provider is safe; transaction approval never uses this path. */ }
  }
  throw new Error('The mainnet RPC could not verify this action. No transaction was submitted.')
}
function bigintQuantity(data: unknown) {
  if (typeof data !== 'string' || !quantity.test(data)) throw new Error('Unexpected mainnet response.')
  return BigInt(data)
}
function address(value: unknown): Address {
  if (typeof value !== 'string' || !isAddress(value, { strict: false })) throw new Error('Connect a valid EVM wallet.')
  return getAddress(value)
}
function firstAccount(value: unknown) {
  return address(Array.isArray(value) ? value[0] : undefined)
}
async function checkChain(rpc: BridgeRpc, expected: TestChain) {
  if (bigintQuantity(await rpc(expected, 'eth_chainId')) !== BigInt(expected)) throw new Error('This route is for mainnet only.')
}
async function confirmWallet(provider: Provider, chain: TestChain, account: Address) {
  const [network, accounts] = await Promise.all([provider.request({ method: 'eth_chainId' }), provider.request({ method: 'eth_accounts' })])
  if (bigintQuantity(network) !== BigInt(chain) || !lowerEq(firstAccount(accounts), account)) throw new Error('Your wallet account or network changed. Review the action again.')
}
export async function connectBridgeWallet(provider: Provider, chain: TestChain) {
  const granted = await provider.request({method:'eth_accounts'})
  const selected = firstAccount(Array.isArray(granted) && granted.length ? granted : await provider.request({ method: 'eth_requestAccounts' }))
  if (bigintQuantity(await provider.request({ method: 'eth_chainId' })) !== BigInt(chain)) {
    const chainId = numberToHex(chain)
    try { await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] }) }
    catch (err) {
      const failure = err as { code?: number; data?: { originalError?: { code?: number } } } | null
      if (failure?.code !== 4902 && failure?.data?.originalError?.code !== 4902) throw err
      await provider.request({ method: 'wallet_addEthereumChain', params: [{ chainId, chainName: NAMES[chain],
        nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 }, rpcUrls: [BRIDGE_RPCS[chain]] }] })
      if (bigintQuantity(await provider.request({ method: 'eth_chainId' })) !== BigInt(chain)) {
        await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] })
      }
    }
  }
  await confirmWallet(provider, chain, selected)
  return selected
}
export type BridgePlan = Readonly<{
  kind: BridgeDirection | 'claim'; chain: TestChain; from: Address; to: Address; data: Hex; value: Hex;
  amount: bigint; maximumFee: bigint; gasLimit: bigint; recipient: Address;
}>
export function nativeBridgeRequest(direction: BridgeDirection, account: Address, input: string) {
  const value = input.trim()
  if (!/^\d{1,3}(?:\.\d{1,18})?$/.test(value)) throw new Error('Enter a positive HYPE amount.')
  const amount = parseEther(value)
  if (amount <= 0n || amount > parseEther('1')) throw new Error('Enter an amount above 0 and no more than 1 HYPE.')
  const from = address(account)
  return direction === 'deposit'
    ? { kind: direction, chain: SOURCE_CHAIN, from, to: INBOX as Address, data: encodeFunctionData({ abi, functionName: 'depositEth' }), value: numberToHex(amount), amount, recipient: from } as const
    : { kind: direction, chain: TARGET_CHAIN, from, to: ARBSYS as Address, data: encodeFunctionData({ abi, functionName: 'withdrawEth', args: [from] }), value: numberToHex(amount), amount, recipient: from } as const
}
function request(plan: Omit<BridgePlan, 'maximumFee' | 'gasLimit'>) {
  return { from: plan.from, to: plan.to, data: plan.data, value: plan.value }
}
async function quote(plan: Omit<BridgePlan, 'maximumFee' | 'gasLimit'>, rpc: BridgeRpc): Promise<BridgePlan> {
  const tx = request(plan), chain = plan.chain
  const [gas, price, balance] = await Promise.all([
    rpc(chain, 'eth_estimateGas', [tx]), rpc(chain, 'eth_gasPrice'), rpc(chain, 'eth_getBalance', [plan.from, 'latest']),
  ]).catch(() => { throw new Error('The mainnet could not estimate this action. Check your HYPE balance and try again.') })
  const estimate = bigintQuantity(gas)
  // Elysium's poster fees can move between estimating the ArbSys call and mining it.
  const gasLimit = chain === TARGET_CHAIN ? (estimate * 7n + 3n) / 4n : (estimate * 6n + 4n) / 5n
  const maximumFee = (gasLimit * bigintQuantity(price) * 5n + 3n) / 4n
  if (maximumFee > parseEther('0.01') || maximumFee <= 0n) throw new Error('The estimated network fee is outside the mainnet limit.')
  if (bigintQuantity(balance) < bigintQuantity(plan.value) + maximumFee) throw new Error(`Not enough HYPE for this action and gas on ${NAMES[chain]}.`)
  return { ...plan, gasLimit, maximumFee }
}
async function ethCall(rpc: BridgeRpc, chain: TestChain, to: Address, data: Hex): Promise<Hex> {
  const result = await rpc(chain, 'eth_call', [{ to, data }, 'latest'])
  if (typeof result !== 'string' || !/^0x(?:[0-9a-f]{2})*$/i.test(result)) throw new Error('Malformed bridge response.')
  return result as Hex
}
export async function prepareNativeBridge(direction: BridgeDirection, account: Address, input: string, rpc = bridgeRpc) {
  const plan = nativeBridgeRequest(direction, account, input)
  await checkChain(rpc, plan.chain)
  if (direction === 'deposit') {
    const rollupAbi = parseAbi(['function chainId() view returns (uint256)', 'function inbox() view returns (address)'])
    const [target, inbox] = await Promise.all((['chainId','inbox'] as const).map(functionName =>
      ethCall(rpc,SOURCE_CHAIN,ROLLUP,encodeFunctionData({abi:rollupAbi,functionName}))))
    if (BigInt(target)!==BigInt(TARGET_CHAIN) || BigInt(inbox)!==BigInt(INBOX)) throw new Error('The rollup destination could not be verified.')
    const paired = await ethCall(rpc, SOURCE_CHAIN, INBOX, encodeFunctionData({ abi, functionName: 'bridge' }))
    if (!lowerEq(decodeFunctionResult({ abi, functionName: 'bridge', data: paired }), BRIDGE)) throw new Error('The canonical mainnet Inbox could not be verified.')
  }
  return quote(plan, rpc)
}
type Log = { address: Address; data: Hex; topics: [Hex, ...Hex[]] }
type Receipt = { transactionHash: Hash; status: Hex; logs: Log[] }
type NitroBlock = { hash: Hash; sendRoot: Hex; sendCount: Hex }
const claimNotReady = 'The withdrawal is not claimable yet. Check again after the rollup confirms it.'
async function confirmedRoot(rpc: BridgeRpc, position: bigint) {
  const lookup = async (functionName: 'latestConfirmed' | 'getAssertion', id?: Hex) => ethCall(rpc, SOURCE_CHAIN, ROLLUP,
    functionName === 'latestConfirmed' ? encodeFunctionData({ abi, functionName }) : encodeFunctionData({ abi, functionName, args: [id!] }))
  const id = decodeFunctionResult({ abi, functionName: 'latestConfirmed', data: await lookup('latestConfirmed') })
  const [, , createdAt, , assertionStatus] = decodeFunctionResult({ abi, functionName: 'getAssertion', data: await lookup('getAssertion', id) })
  if (assertionStatus !== 2) throw new Error(claimNotReady)
  const head = bigintQuantity(await rpc(SOURCE_CHAIN, 'eth_blockNumber', []))
  // Search the recent tip and the creation window, both bounded for public RPC limits.
  const ranges = [
    [head > 799n ? head - 799n : 0n, head],
    [createdAt, createdAt + 799n < head ? createdAt + 799n : head],
  ].filter(([a,b]) => a <= b)
  const attempts = await Promise.allSettled(ranges.map(([fromBlock,toBlock]) => rpc(SOURCE_CHAIN, 'eth_getLogs', [{
    address: ROLLUP, fromBlock: numberToHex(fromBlock), toBlock: numberToHex(toBlock), topics: [TOPICS, id],
  }])))
  const matching = attempts.flatMap(result => result.status === 'fulfilled' && Array.isArray(result.value) ? result.value as Log[] : [])
  for (const log of matching) {
    if (!lowerEq(log.address, ROLLUP)) continue
    let blockHash: Hex, sendRoot: Hex
    try {
      const e = decodeEventLog({ abi, data: log.data, topics: log.topics })
      if (e.eventName !== 'AssertionConfirmed' || !lowerEq(e.args.assertionHash,id)) continue
      ;({ blockHash, sendRoot } = e.args)
    } catch { continue }
    const block = await rpc(TARGET_CHAIN, 'eth_getBlockByHash', [blockHash, false]) as NitroBlock | null
    if (!block || !lowerEq(block.hash, blockHash) || !lowerEq(block.sendRoot, sendRoot)) continue
    const size = bigintQuantity(block.sendCount)
    if (size <= position) throw new Error(claimNotReady)
    const acceptedBlock = await ethCall(rpc, SOURCE_CHAIN, OUTBOX, encodeFunctionData({ abi, functionName: 'roots', args: [sendRoot] }))
    if (lowerEq(acceptedBlock, blockHash)) return { sendRoot, size }
  }
  throw new Error('A confirmed claim root could not be verified. Check again later.')
}
export async function prepareNativeClaim(sourceHash: Hash, account: Address, rpc = bridgeRpc) {
  if (!validSourceHash(sourceHash)) throw new Error('Enter a valid Elysium withdrawal hash.')
  await Promise.all([checkChain(rpc, SOURCE_CHAIN), checkChain(rpc, TARGET_CHAIN)])
  const receipt = await rpc(TARGET_CHAIN, 'eth_getTransactionReceipt', [sourceHash]) as Receipt | null
  if (!receipt || !lowerEq(receipt.transactionHash, sourceHash) || receipt.status !== '0x1' || !Array.isArray(receipt.logs)) throw new Error('A successful Elysium withdrawal is required.')
  const messages = receipt.logs.flatMap(log => {
    if (!lowerEq(log.address, ARBSYS)) return []
    try {
      const e = decodeEventLog({ abi, data: log.data, topics: log.topics })
      return e.eventName === 'L2ToL1Tx' ? [e.args] : []
    } catch { return [] }
  })
  if (messages.length !== 1 || messages[0].data !== '0x' || messages[0].callvalue <= 0n) throw new Error('Only single native HYPE withdrawals are supported.')
  const w = messages[0], from = address(account)
  if (!lowerEq(w.destination, from)) throw new Error('Connect the wallet listed as the withdrawal recipient.')
  const [pair, allowed, spent] = await Promise.all([
    ethCall(rpc, SOURCE_CHAIN, OUTBOX, encodeFunctionData({ abi, functionName: 'bridge' })),
    ethCall(rpc, SOURCE_CHAIN, BRIDGE, encodeFunctionData({ abi, functionName: 'allowedOutboxes', args: [OUTBOX] })),
    ethCall(rpc, SOURCE_CHAIN, OUTBOX, encodeFunctionData({ abi, functionName: 'isSpent', args: [w.position] })),
  ])
  if (!lowerEq(pair, numberToHex(BigInt(BRIDGE), {size: 32})) || allowed !== numberToHex(1, {size: 32})) throw new Error('The canonical mainnet Outbox could not be verified.')
  if (spent === numberToHex(1, {size: 32})) throw new Error('This withdrawal has already been claimed.')
  if (spent !== numberToHex(0, {size: 32})) throw new Error('The claim status could not be verified.')
  const { sendRoot, size } = await confirmedRoot(rpc, w.position)
  const response = await ethCall(rpc, TARGET_CHAIN, NODE_INTERFACE, encodeFunctionData({ abi, functionName: 'constructOutboxProof', args: [size, w.position] }))
  const [, root, proof] = decodeFunctionResult({ abi, functionName: 'constructOutboxProof', data: response })
  if (!word.test(root) || !lowerEq(root, sendRoot) || proof.length > 64) throw new Error('The withdrawal proof could not be verified.')
  const data = encodeFunctionData({ abi, functionName: 'executeTransaction', args: [
    proof, w.position, w.caller, w.destination, w.arbBlockNum, w.ethBlockNum, w.timestamp, w.callvalue, w.data,
  ] })
  return quote({ kind: 'claim', chain: SOURCE_CHAIN, from, to: OUTBOX, data, value: '0x0', amount: w.callvalue, recipient: from }, rpc)
}
export async function submitBridgePlan(provider: Provider, plan: BridgePlan, rpc = bridgeRpc, beforeSend?: () => void) {
  await confirmWallet(provider, plan.chain, plan.from)
  await checkChain(rpc, plan.chain)
  const fresh = await quote(plan, rpc)
  if ((fresh.maximumFee * 4n) / 5n > plan.maximumFee) throw new Error('The gas quote increased. Review the updated fee before approving.')
  await confirmWallet(provider, plan.chain, plan.from)
  beforeSend?.()
  const hash = await provider.request({ method: 'eth_sendTransaction', params: [{ ...request(plan), gas: numberToHex(fresh.gasLimit), chainId: numberToHex(plan.chain) }] })
  if (typeof hash !== 'string' || !validSourceHash(hash)) throw new Error('The wallet did not return a hash. Check wallet activity before trying again.')
  return hash
}
