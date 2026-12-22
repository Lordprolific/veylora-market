import { createPublicClient, decodeEventLog, erc20Abi, formatUnits, http, isAddress, keccak256, parseAbiItem, toEventSelector, toHex, zeroAddress, type Address, type Hex } from 'viem'
import type { SupabaseClient } from '@supabase/supabase-js'
import { vaultPaymentAssets, type VaultPaymentAsset } from '../src/lib/vault-payment-assets.ts'

const assets = ['HYPE', 'USDC', 'VEYLORA'] as const
const assetByAddress = new Map<string, VaultPaymentAsset>(assets.map(asset => [vaultPaymentAssets[asset].address, asset] as const))

const chainId = 99901
const shielded = parseAbiItem('event Shielded(bytes32 indexed commitment, address indexed asset, uint256 amount, uint256 leafIndex, address indexed from)')
const unshielded = parseAbiItem('event Unshielded(bytes32 indexed nullifier, address indexed asset, address indexed to, uint256 amount)')
const confirmationDepth = 32n
const maxHistoryWindows = 32
const windowSize = 950_000n
type AmountLog = { args: { asset?: Address; amount?: bigint }; removed?: boolean }
export function sumPublicAmounts(logs: readonly AmountLog[]) {
  const totals = { HYPE: 0n, USDC: 0n, VEYLORA: 0n }
  const counts = { HYPE: 0, USDC: 0, VEYLORA: 0 }
  for (const log of logs) {
    if (log.removed) throw new Error('Unstable log range')
    const asset = assetByAddress.get(log.args.asset?.toLowerCase() ?? '')
    if (!asset || typeof log.args.amount !== 'bigint' || log.args.amount < 0n) throw new Error('Invalid on-chain Vault event')
    totals[asset] += log.args.amount
    counts[asset]++
  }
  const amountFor = (asset: VaultPaymentAsset) => ({ count: counts[asset], amount: formatUnits(totals[asset], vaultPaymentAssets[asset].decimals) })
  return { HYPE: amountFor('HYPE'), USDC: amountFor('USDC'), VEYLORA: amountFor('VEYLORA') }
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
  const bytecode = await rpc.getCode({ address, blockNumber: block })
  if (!bytecode || keccak256(bytecode) !== codeHash) throw new Error('Unexpected mainnet Vault runtime')

  async function readHistory() {
    const windows: { fromBlock: bigint; toBlock: bigint }[] = []
    for (let n = firstBlock; n <= block; n += windowSize) {
      if (windows.length >= maxHistoryWindows) return null
      windows.push({ fromBlock: n, toBlock: n + windowSize - 1n < block ? n + windowSize - 1n : block })
    }
    const eventAbi = [shielded, unshielded] as const
    const assetTopics = assets.map(asset => ('0x' + vaultPaymentAssets[asset].address.slice(2).padStart(64, '0')) as Hex)
    const eventTopics = eventAbi.map(event => toEventSelector(event))
    const deposits: AmountLog[] = []
    const withdrawals: AmountLog[] = []
    // One request per window covers both event types and all three indexed assets.
    // Pace cold reads against the public RPC's rate limit.
    for (let i = 0; i < windows.length; i += 2) {
      const batch = await Promise.all(windows.slice(i, i + 2).map(({ fromBlock, toBlock }) => rpc.request({
        method: 'eth_getLogs',
        params: [{ address, fromBlock: toHex(fromBlock), toBlock: toHex(toBlock), topics: [eventTopics, null, assetTopics] }],
      })))
      for (const logs of batch) for (const log of logs) {
        const decoded = decodeEventLog({ abi: eventAbi, topics: log.topics, data: log.data, strict: true })
        const list = decoded.eventName === 'Shielded' ? deposits : withdrawals
        list.push({ args: decoded.args, removed: log.removed })
      }
    }
    // Do not return raw events, transaction metadata or addresses.
    return { deposits: sumPublicAmounts(deposits), withdrawals: sumPublicAmounts(withdrawals) }
  }
  const [balances, history] = await Promise.all([
    Promise.allSettled(assets.map(async asset => {
      const config = vaultPaymentAssets[asset]
      const balance = asset === 'HYPE'
        ? await rpc.getBalance({ address, blockNumber: block })
        : await rpc.readContract({ address: config.address, abi: erc20Abi, functionName: 'balanceOf', args: [address], blockNumber: block })
      return formatUnits(balance, config.decimals)
    })),
    readHistory().catch(() => null),
  ])
  return {
    block: block.toString(),
    assets: assets.map((asset, i) => {
      const balance = balances[i]
      return {
        asset,
        balance: balance.status === 'fulfilled' ? balance.value : null,
        deposits: history?.deposits[asset] ?? null,
        withdrawals: history?.withdrawals[asset] ?? null,
      }
    }),
  }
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
    chainCache = { key, expires: Date.now() + (value.assets.every(asset => asset.balance !== null && asset.deposits !== null && asset.withdrawals !== null) ? 120_000 : 20_000), value }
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
