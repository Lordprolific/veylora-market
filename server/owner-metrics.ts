import { createPublicClient, formatEther, http, isAddress, keccak256, parseAbiItem, zeroAddress, type Address, type Hex } from 'viem'
import type { SupabaseClient } from '@supabase/supabase-js'

const chainId = 99901
const shielded = parseAbiItem('event Shielded(bytes32 indexed commitment, address indexed asset, uint256 amount, uint256 leafIndex, address indexed from)')
const unshielded = parseAbiItem('event Unshielded(bytes32 indexed nullifier, address indexed asset, address indexed to, uint256 amount)')
const confirmationDepth = 32n
const maxHistory = 8_000_000n
const windowSize = 950_000n
type AmountLog = { args: { amount?: bigint }; removed?: boolean }
export function sumPublicAmounts(logs: readonly AmountLog[]) {
  let total = 0n
  let count = 0
  for (const log of logs) {
    if (log.removed) throw new Error('Unstable log range')
    if (typeof log.args.amount !== 'bigint' || log.args.amount < 0n) throw new Error('Invalid on-chain amount')
    total += log.args.amount
    count++
  }
  return { count, hype: formatEther(total) }
}

function poolConfig(_env: NodeJS.ProcessEnv) {
  const address = '0x10c4b04c78c9d4713877f36f0ded13ac61f487e1' as Address
  const block = '20559329'
  const codeHash = '0x6c08d853f894304930eb234dac17256cdbe0bf1141c3c0df2ef61690603c629d'
  if (!address || !isAddress(address) || address === zeroAddress || !block || !/^[1-9]\d{0,11}$/.test(block) ||
    !codeHash || !/^0x[a-fA-F0-9]{64}$/.test(codeHash)) throw new Error('Missing approved mainnet Vault')
  return { address, firstBlock: BigInt(block), codeHash: codeHash.toLowerCase() }
}

async function readPool(env: NodeJS.ProcessEnv) {
  const { address, firstBlock, codeHash } = poolConfig(env)
  const rpc = createPublicClient({ transport: http('https://rpc.elysium.kinetiq.xyz', { timeout: 7000, retryCount: 2, retryDelay: 600 }) })
  const [id, head] = await Promise.all([rpc.getChainId(), rpc.getBlockNumber({ cacheTime: 0 })])
  const block = head - confirmationDepth
  if (id !== chainId || block < firstBlock) throw new Error('Unexpected Vault network or block')
  const [bytecode, balance] = await Promise.all([rpc.getCode({ address, blockNumber: block }), rpc.getBalance({ address, blockNumber: block })])
  if (!bytecode || keccak256(bytecode) !== codeHash) throw new Error('Unexpected mainnet Vault runtime')
  const base = { block: block.toString(), balanceHype: formatEther(balance) }
  if (block - firstBlock >= maxHistory) return { ...base, deposits: null, withdrawals: null }
  try {
    const windows: { fromBlock: bigint; toBlock: bigint }[] = []
    for (let n = firstBlock; n <= block; n += windowSize) windows.push({ fromBlock: n, toBlock: n + windowSize - 1n < block ? n + windowSize - 1n : block })
    const logs = await Promise.all(windows.map(range => Promise.all([
      rpc.getLogs({ ...range, address: address as Address, event: shielded, args: { asset: zeroAddress }, strict: true }),
      rpc.getLogs({ ...range, address: address as Address, event: unshielded, args: { asset: zeroAddress }, strict: true }),
    ])))
    // Do not retain or return raw events, transaction metadata or addresses.
    return { ...base, deposits: sumPublicAmounts(logs.flatMap(pair => pair[0])), withdrawals: sumPublicAmounts(logs.flatMap(pair => pair[1])) }
  } catch { return { ...base, deposits: null, withdrawals: null } }
}

type VaultTotals = Awaited<ReturnType<typeof readPool>>
let chainCache: { key: string; expires: number; value: VaultTotals } | undefined
let activeRead: { key: string; promise: Promise<VaultTotals> } | undefined
function loadPool(env: NodeJS.ProcessEnv) {
  const cfg = poolConfig(env)
  const key = [cfg.address.toLowerCase(), cfg.firstBlock, cfg.codeHash as Hex].join(':')
  if (chainCache?.key === key && chainCache.expires > Date.now()) return Promise.resolve(chainCache.value)
  if (activeRead?.key === key) return activeRead.promise
  const promise = readPool(env).then(value => {
    chainCache = { key, expires: Date.now() + (value.deposits ? 120_000 : 20_000), value }
    return value
  }).finally(() => { if (activeRead?.promise === promise) activeRead = undefined })
  activeRead = { key, promise }
  return promise
}

export async function getOwnerMetrics(db: SupabaseClient, env = process.env) {
  const now = Date.now()
  const newSince = new Date(now - 7 * 86_400_000).toISOString()
  const [accounts, pool] = await Promise.allSettled([
    (async () => {
      const [all, recent] = await Promise.all([
        db.from('mainnet_preview_wallets').select('user_id', { head: true, count: 'exact' }),
        db.from('mainnet_preview_wallets').select('user_id', { head: true, count: 'exact' }).gte('verified_at', newSince),
      ])
      if (all.error || recent.error || all.count === null || recent.count === null) throw new Error('Aggregate count unavailable')
      return { verified: all.count, newlyVerified7d: recent.count }
    })(),
    Promise.resolve().then(() => loadPool(env)),
  ])
  return {
    asOf: new Date(now).toISOString(),
    network: { id: chainId, label: 'Elysium Mainnet' },
    accounts: accounts.status === 'fulfilled' ? accounts.value : null,
    vault: pool.status === 'fulfilled' ? pool.value : null,
  }
}
