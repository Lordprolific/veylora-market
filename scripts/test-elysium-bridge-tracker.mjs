import { test } from 'node:test'
import assert from 'node:assert/strict'
import { concatHex, encodeAbiParameters, encodeEventTopics, keccak256, numberToHex, parseAbi, zeroHash } from 'viem'
import { BRIDGE, INBOX, OUTBOX, nativeDepositHash, pollNativeBridge, readNativeDeposit, trackNativeBridge, trackNativeWithdrawal } from '../src/lib/elysium-bridge-tracker.ts'

const sender = '0x' + '11'.repeat(20)
const recipient = '0x' + '22'.repeat(20)
const sourceHash = '0x' + 'aa'.repeat(32)
const amount = 50_000_000_000_000_000n
// Independently calculated (canonical RLP bytes + Keccak), no live funds or user wallets.
const childHash = '0x0636d5d9c1bb56749a8611eb96d6be917fdd8f4b8b3b5e51964518e0893b5e5c'
const abi = parseAbi([
  'event InboxMessageDelivered(uint256 indexed messageNum, bytes data)',
  'event MessageDelivered(uint256 indexed messageIndex, bytes32 indexed beforeInboxAcc, address inbox, uint8 kind, address sender, bytes32 messageDataHash, uint256 baseFeeL1, uint64 timestamp)',
])
const payload = concatHex([recipient, numberToHex(amount, { size: 32 })])
const address = { type: 'address' }
const uint = { type: 'uint256' }
const inboxEvent = (i = 42n, data = payload) => ({
  address: INBOX,
  topics: encodeEventTopics({ abi, eventName: 'InboxMessageDelivered', args: { messageNum: i } }),
  data: encodeAbiParameters([{ type: 'bytes' }], [data]),
})
const bridgeEvent = ({ i = 42n, kind = 12, linked = INBOX, dataHash = keccak256(payload) } = {}) => ({
  address: BRIDGE,
  topics: encodeEventTopics({ abi, eventName: 'MessageDelivered', args: { messageIndex: i, beforeInboxAcc: zeroHash } }),
  data: encodeAbiParameters([address, { type: 'uint8' }, address, { type: 'bytes32' }, uint, { type: 'uint64' }],
    [linked, kind, sender, dataHash, 1n, 1n]),
})
const logs = [bridgeEvent(), inboxEvent()]
const sourceReceipt = { transactionHash: sourceHash, status: '0x1', logs }
const childReceipt = { transactionHash: childHash, status: '0x1', logs: [] }
const childTransaction = { hash: childHash, type: '0x64', from: sender, to: recipient, value: numberToHex(amount) }
const mock = ({ source = sourceReceipt, child = childReceipt, tx = childTransaction, parentChain = '0x3e6', childChain = '0x185d9', outage = false } = {}) =>
  async (url, method) => {
    const parent = url.includes('hyperliquid-testnet')
    if (outage) throw new Error('429')
    if (method === 'eth_chainId') return parent ? parentChain : childChain
    if (method === 'eth_getTransactionReceipt') return parent ? source : child
    if (method === 'eth_getTransactionByHash' && !parent) return tx
    throw new Error('Unexpected RPC method')
  }

test('native deposit ID matches an independent fixed-width request ID fixture', () => {
  assert.equal(nativeDepositHash(42n, sender, recipient, amount), childHash)
  assert.equal(nativeDepositHash(0n, sender, recipient, amount), '0xcc4358ff931231829bad8bc4eb2a8c2419f7fec361a8266ab1c07db29d8a1ba9')
  assert.deepEqual(readNativeDeposit(logs), { childHash, sender, recipient, amount })
})

test('source receipt only is not a wallet credit', async () => {
  assert.equal((await trackNativeBridge(sourceHash, mock({ source: null }))).state, 'source-pending')
  assert.equal((await trackNativeBridge(sourceHash, mock({ child: null }))).state, 'destination-pending')
  assert.equal((await trackNativeBridge(sourceHash, mock({ tx: null }))).state, 'destination-pending')
  assert.equal((await trackNativeBridge(sourceHash, mock())).state, 'wallet-confirmed')
})

test('rejects wrong message kind, inbox, payload digest, ID, and multiple deposits', () => {
  for (const b of [
    bridgeEvent({ kind: 9 }),
    bridgeEvent({ linked: sender }),
    bridgeEvent({ dataHash: zeroHash }),
    bridgeEvent({ i: 43n }),
    { ...bridgeEvent(), address: sender },
  ]) assert.equal(readNativeDeposit([b, inboxEvent()]), null)
  assert.equal(readNativeDeposit([bridgeEvent(), inboxEvent(), bridgeEvent({ i: 43n }), inboxEvent(43n)]), null)
  assert.equal(readNativeDeposit([bridgeEvent(), inboxEvent(), inboxEvent()]), null)
})

test('wrong chains, malformed receipts, reverts and outages cannot confirm', async () => {
  assert.equal((await trackNativeBridge(sourceHash, mock({ source: { ...sourceReceipt, status: '0x0' } }))).state, 'source-failed')
  assert.equal((await trackNativeBridge(sourceHash, mock({ child: { ...childReceipt, status: '0x0' } }))).state, 'destination-failed')
  assert.equal((await trackNativeBridge(sourceHash, mock({ source: { ...sourceReceipt, logs: [] } }))).state, 'unsupported')
  for (const args of [
    { parentChain: '0x3e7' }, { childChain: '0x1863d' }, { outage: true },
    { child: { ...childReceipt, transactionHash: sourceHash } },
    { tx: { ...childTransaction, to: sender } }, { tx: { ...childTransaction, value: '0x1' } },
    { tx: { ...childTransaction, type: '0x2' } },
  ]) assert.equal((await trackNativeBridge(sourceHash, mock(args))).state, 'unavailable')
})

function fakePollClock() {
  let elapsed = 0
  let next
  return {
    date: () => elapsed,
    schedule(run, ms) {
      assert.equal(next, undefined)
      next = { run, ms }
      return () => { next = undefined }
    },
    async tick() {
      await Promise.resolve()
      if (!next) return false
      const { run, ms } = next
      next = undefined
      elapsed += ms
      run()
      await Promise.resolve()
      return true
    },
  }
}

test('polling survives an outage and catches a receipt arriving after 78 seconds', async () => {
  const clock = fakePollClock()
  const seen = []
  const stop = pollNativeBridge(sourceHash, (result, queued) => seen.push({ time: clock.date(), state: result.state, queued }), {
    schedule: clock.schedule,
    lookup: async hash => {
      assert.equal(hash, sourceHash)
      const t = clock.date()
      if (t === 30_000 || t === 45_000) throw new Error('temporary rate limit')
      if (t < 78_000) return { state: 'destination-pending' }
      return { state: 'wallet-confirmed' }
    },
  })
  while (await clock.tick()) {}
  assert.deepEqual(seen.map(x => x.time), [0, 15_000, 30_000, 45_000, 60_000, 75_000, 90_000])
  assert.equal(seen[2].state, 'unavailable')
  assert.equal(seen[3].queued, true)
  assert.deepEqual(seen.at(-1), { time: 90_000, state: 'wallet-confirmed', queued: false })
  stop()
})

test('exhausted polling pauses without declaring a failure; manual restart rechecks the same hash', async () => {
  const clock = fakePollClock()
  const seen = []
  const start = () => pollNativeBridge(sourceHash, (result, queued) => seen.push({ time: clock.date(), state: result.state, queued }), {
    schedule: clock.schedule,
    lookup: async hash => {
      assert.equal(hash, sourceHash)
      return { state: 'source-pending' }
    },
  })
  const stop = start()
  while (await clock.tick()) {}
  assert.equal(seen.length, 8)
  assert.deepEqual(seen.at(-1), { time: 105_000, state: 'source-pending', queued: false })
  stop()
  const stopRestart = start()
  await clock.tick()
  assert.deepEqual(seen.at(-1), { time: 120_000, state: 'source-pending', queued: true })
  stopRestart()
  assert.equal(await clock.tick(), false)
})

const arbSys = '0x0000000000000000000000000000000000000064'
const outboxAbi = parseAbi([
  'event L2ToL1Tx(address caller, address indexed destination, uint256 indexed hash, uint256 indexed position, uint256 arbBlockNum, uint256 ethBlockNum, uint256 timestamp, uint256 callvalue, bytes data)',
])
const reverseLog = ({ target = arbSys, value = amount, payload = '0x', receiver = recipient } = {}) => ({
  address: target,
  topics: encodeEventTopics({ abi: outboxAbi, eventName: 'L2ToL1Tx', args: { destination: receiver, hash: 15n, position: 42n } }),
  data: encodeAbiParameters([address, uint, uint, uint, uint, { type: 'bytes' }], [sender, 100n, 99n, 10n, value, payload]),
})
const word = n => numberToHex(n, { size: 32 })
const reverseMock = ({
  source = { transactionHash: sourceHash, status: '0x1', logs: [reverseLog()] },
  chain = '0x3e6', paired = word(BigInt(BRIDGE)), active = word(1), spent = word(0),
} = {}) => async (url, method, args) => {
  const parent = url.includes('hyperliquid-testnet')
  if (method === 'eth_chainId') return parent ? chain : '0x185d9'
  if (method === 'eth_getTransactionReceipt' && !parent) return source
  if (method === 'eth_call' && parent) {
    const { to, data } = args[0]
    if (data === '0xe78cea92' && to === OUTBOX) return paired
    if (data === '0x' + '413b35bd' + word(BigInt(OUTBOX)).slice(2) && to === BRIDGE) return active
    if (data === '0x' + '5a129efe' + word(42).slice(2) && to === OUTBOX) return spent
  }
  throw Error('Unexpected withdrawal RPC')
}
test('withdrawal initiation is not a parent claim', async () => {
  assert.deepEqual(await trackNativeWithdrawal(sourceHash, reverseMock()), {
    state: 'withdrawal-pending',
    withdrawal: { position: 42n, recipient, amount },
  })
  assert.equal((await trackNativeWithdrawal(sourceHash, reverseMock({ spent: word(1) }))).state, 'withdrawal-claimed')
})
test('withdrawal tracker fails closed on malformed and unsupported evidence', async () => {
  for (const params of [{ chain: '0x3e7' }, { active: word(0) }, { paired: word(0) }, { spent: word(2) }]) {
    assert.equal((await trackNativeWithdrawal(sourceHash, reverseMock(params))).state, 'unavailable')
  }
  for (const logs of [[reverseLog({ target: sender })], [reverseLog({ value: 0n })], [reverseLog({ payload: '0xff' })], [reverseLog(), reverseLog()]]) {
    assert.equal((await trackNativeWithdrawal(sourceHash, reverseMock({ source: { transactionHash: sourceHash, status: '0x1', logs } }))).state, 'unsupported')
  }
  assert.equal((await trackNativeWithdrawal(sourceHash, reverseMock({ source: null }))).state, 'source-pending')
})
