import { createPublicClient, createWalletClient, custom, decodeFunctionData, defineChain, encodeFunctionData, erc20Abi, formatUnits, getAddress, http, keccak256, parseAbi, parseUnits, type Address, type EIP1193Provider } from 'viem'
import { HYPE_RPC } from './hype-vault-config'
import type { Provider } from './elysium-market-auth'
import { matchesPendingTestSwap, pendingTestSwap, publicSwapHash, publicSwapMarker, type PendingTestSwap } from './testnet-swap-recovery'
import { vaultPaymentAssets } from './vault-payment-assets'

const rpc = defineChain({ id: 99801, name: 'Elysium Testnet', testnet: true, nativeCurrency: { name: 'Test HYPE', symbol: 'HYPE', decimals: 18 }, rpcUrls: { default: { http: [HYPE_RPC] } } })
const router = '0x72D435b8030A5195Bdb7594EDEa1ff315B9994c7'
const pair = '0xfb3a6F0b6Ec7837EAF298Efe0e5DC534Bf1D746a'
const wrapped = '0xfF5681eB95bBaCfbB334F80fCDBc31fB59F22332'
const usdc = vaultPaymentAssets.USDC.address
const routerHash = '0xf57cb0c0c73b617d43bb6cce97fbffe9821a15c4cdf1521dc4e0b64a25267b5d'
const pairHash = '0x93e5f5253de386c5581d3041fa28d70cc49b140fe5bc4354678f7665c55e61e6'
const abi = parseAbi([
  'function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)',
  'function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)',
  'function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)',
])
const chain = createPublicClient({chain: rpc, transport: http(HYPE_RPC, {timeout: 8_000, retryCount: 0})})
export type SwapSide = 'HYPE' | 'USDC'
export type TestSwapQuote = { from: SwapSide; amount: bigint; out: bigint; min: bigint; expires: number }
export function swapAmount(value: string, asset: SwapSide) {
  const places = vaultPaymentAssets[asset].decimals
  if (!(new RegExp('^\\d{1,3}(?:\\.\\d{1,' + places + '})?$')).test(value)) throw new Error('Enter a valid testnet amount.')
  const amount = parseUnits(value, places)
  const cap = parseUnits(asset === 'HYPE' ? '0.01' : '10', places)
  if (amount <= 0n || amount > cap) throw new Error('The preview limit is 0.01 test HYPE or 10 test USDC per swap.')
  return amount
}
export function swapOutput(q: TestSwapQuote, min = false) {
  return formatUnits(min ? q.min : q.out, q.from === 'HYPE' ? 6 : 18)
}
export const testSwapQuoteEnabled = (import.meta.env?.VITE_TESTNET_SWAP_QUOTE_PREVIEW === 'true' || import.meta.env?.VITE_TESTNET_SWAP_ENABLED === 'true')
const swapWritesEnabled = (import.meta.env?.VITE_TESTNET_SWAP_WRITE_PREVIEW === 'true' || import.meta.env?.VITE_TESTNET_SWAP_ENABLED === 'true')
const pathFor = (from: SwapSide) => from === 'HYPE' ? [wrapped, usdc] as const : [usdc, wrapped] as const
async function verifyRoute() {
  const [id, code, lp] = await Promise.all([chain.getChainId(), chain.getCode({ address: router }), chain.getCode({ address: pair })])
  if (id !== rpc.id || !code || !lp || keccak256(code) !== routerHash || keccak256(lp) !== pairHash) {
    throw new Error('This Elysium Testnet swap route could not be verified.')
  }
}
export async function quoteTestnetSwap(from: SwapSide, text: string): Promise<TestSwapQuote> {
  const amount = swapAmount(text.trim(), from)
  await verifyRoute()
  const [input, out] = await chain.readContract({ address: router, abi, functionName: 'getAmountsOut', args: [amount, pathFor(from)] })
  if (input !== amount || !out || out < 100n) throw new Error('No usable quote is available for that amount.')
  return { from, amount, out, min: out * 99n / 100n, expires: Date.now() + 60_000 }
}
const gasMessage = (from: SwapSide) => from === 'HYPE'
  ? 'Not enough test HYPE on Elysium Testnet to cover the swap and gas. Bridge test HYPE to Elysium or lower the swap amount.'
  : 'Keep some test HYPE on Elysium Testnet for gas, even when swapping USDC.'

export function checkSwapGasBalance(from: SwapSide, amount: bigint, balance: bigint) {
  if (balance === 0n || (from === 'HYPE' && balance <= amount)) throw new Error(gasMessage(from))
}

export function swapErrorMessage(error: Error, from: SwapSide) {
  if (/(insufficient funds|gas \* gas fee \+ value|exceeds the balance of the account)/i.test(error.message)) return gasMessage(from)
  return error.message.split('\n')[0].slice(0, 240)
}

export const testSwapCanSubmit = swapWritesEnabled
export async function submitTestnetSwap(q: TestSwapQuote, provider: Provider, account: Address) {
  if (!swapWritesEnabled || !navigator.locks) throw new Error('Swap submissions are not enabled in this preview.')
  return navigator.locks.request('veylora:public-swap:99801:' + account.toLowerCase(), async () => {
    const wallet = createWalletClient({chain: rpc, account, transport: custom(provider as unknown as EIP1193Provider)})
    const check = async () => {
      if (Date.now() >= q.expires) throw new Error('The quote expired. Request a new quote.')
      if (await wallet.getChainId() !== rpc.id || (await wallet.getAddresses())[0]?.toLowerCase() !== account.toLowerCase()) {
        throw new Error('Reconnect the original wallet on Elysium Testnet.')
      }
    }
    await verifyRoute()
    await check()
    const marker = publicSwapMarker(account)
    const previous = pendingTestSwap(localStorage, account)
    if (previous) {
      if (!previous.hash && await tryClearExpiredTestSwap(wallet, account, previous)) {
        return { expiredAttemptCleared: true } as const
      }
      throw new PreviousSwapNeedsReview(previous.hash)
    }
    const gasBalance = await chain.getBalance({ address: account, blockTag: 'pending' })
    checkSwapGasBalance(q.from, q.amount, gasBalance)
    if (q.from === 'USDC') {
      const allowance = () => chain.readContract({ address: usdc, abi: erc20Abi, functionName: 'allowance', args: [account, router] })
      if (await allowance() < q.amount) {
        const approval = await chain.simulateContract({ account, address: usdc, abi: erc20Abi, functionName: 'approve', args: [router, q.amount] })
        if (!approval.result) throw new Error('Test USDC rejected the approval.')
        await check()
        const hash = await wallet.writeContract(approval.request)
        if ((await chain.waitForTransactionReceipt({ hash, timeout: 30_000 })).status !== 'success' || await allowance() < q.amount) {
          throw new Error('Test USDC approval was not confirmed.')
        }
      }
    }
    await check()
    const to = getAddress(account)
    const deadline = BigInt(Math.floor(q.expires / 1000))
    const params = { account, address: router, abi } as const
    let record: PendingTestSwap | undefined
    async function sign() {
      if (q.from === 'HYPE') {
        const prepared = await chain.simulateContract({ ...params, functionName: 'swapExactETHForTokens', args: [q.min, pathFor(q.from), to, deadline], value: q.amount })
        await check()
        record = { data: encodeFunctionData({abi, functionName:'swapExactETHForTokens', args:[q.min, pathFor(q.from), to, deadline]}), value: q.amount.toString() }
        localStorage.setItem(marker, JSON.stringify(record))
        return wallet.writeContract(prepared.request)
      }
      const prepared = await chain.simulateContract({ ...params, functionName: 'swapExactTokensForETH', args: [q.amount, q.min, pathFor(q.from), to, deadline] })
      await check()
      record = { data: encodeFunctionData({abi, functionName:'swapExactTokensForETH', args:[q.amount, q.min, pathFor(q.from), to, deadline]}), value: '0' }
      localStorage.setItem(marker, JSON.stringify(record))
      return wallet.writeContract(prepared.request)
    }
    const hash = await sign().catch((error: unknown) => {
      const e = error as { code?: number; cause?: {code?: number} }
      if (e.code === 4001 || e.cause?.code === 4001) localStorage.removeItem(marker)
      throw error
    })
    if (!record || !publicSwapHash(hash)) throw new Error('The wallet did not return a usable swap hash. Check its activity before retrying.')
    localStorage.setItem(marker, JSON.stringify({...record, hash}))
    const receipt = await chain.waitForTransactionReceipt({ hash, confirmations: 2, timeout: 45_000 }).catch(() => null)
    if (!receipt) return {hash, confirmed: false, expiredAttemptCleared: false} as const
    const tx = await chain.getTransaction({hash}).catch(()=>null)
    if (!tx || !matchesPendingTestSwap({...record, hash}, account, router, tx) || receipt.transactionHash.toLowerCase() !== hash.toLowerCase()) {
      return {hash, confirmed: false, expiredAttemptCleared: false} as const
    }
    localStorage.removeItem(marker)
    if (receipt.status !== 'success') throw new Error('The swap reverted. No swap output was confirmed.')
    return {hash, confirmed: true, expiredAttemptCleared: false} as const
  })
}

export function canClearExpiredTestSwap(row: PendingTestSwap, confirmedTime: bigint, confirmedNonce: number, pendingNonce: number) {
  if (row.hash || confirmedNonce !== pendingNonce) return false
  try {
    const call = decodeFunctionData({abi, data: row.data})
    const deadline = call.functionName === 'swapExactETHForTokens' ? call.args[3]
      : call.functionName === 'swapExactTokensForETH' ? call.args[4] : null
    return deadline !== null && confirmedTime > deadline
  } catch { return false }
}

const expiredSwapMessage = 'Expired attempt cleared. Check your wallet activity and balances for any earlier fill, then get a fresh quote.'
export { expiredSwapMessage }
export class PreviousSwapNeedsReview extends Error {
  constructor(readonly swapHash?: string) {
    super(swapHash ? 'A previous swap has a transaction hash. Check its status before trying again.'
      : 'The previous swap could not be cleared. If your wallet shows a transaction hash, paste it below and check its status.')
  }
}

async function tryClearExpiredTestSwap(wallet: Pick<ReturnType<typeof createWalletClient>, 'getAddresses' | 'getChainId'>, account: Address, row: PendingTestSwap) {
  const head = await chain.getBlockNumber({cacheTime: 0})
  if (head < 1n) throw new Error('The swap could not be checked yet.')
  const [confirmed, confirmedNonce, pendingNonce] = await Promise.all([
    chain.getBlock({blockNumber: head - 1n}),
    chain.getTransactionCount({address: account, blockNumber: head - 1n}),
    chain.getTransactionCount({address: account, blockTag: 'pending'}),
  ])
  if (await wallet.getChainId() !== rpc.id || (await wallet.getAddresses())[0]?.toLowerCase() !== account.toLowerCase()) {
    throw new Error('The wallet changed. Switch back to the original account to check this swap.')
  }
  if (!canClearExpiredTestSwap(row, confirmed.timestamp, confirmedNonce, pendingNonce)) return false
  localStorage.removeItem(publicSwapMarker(account))
  return true
}

export async function reconcileTestnetSwap(provider: Provider, walletHash?: string, clearExpired = false) {
  if (!navigator.locks) throw new Error('This browser cannot safely check the previous swap.')
  const wallet = createWalletClient({ chain: rpc, transport: custom(provider as unknown as EIP1193Provider) })
  const [account] = await wallet.getAddresses()
  if (!account || await wallet.getChainId() !== rpc.id) throw new Error('Open the original wallet account on Elysium Testnet.')
  return navigator.locks.request('veylora:public-swap:99801:' + account.toLowerCase(), async () => {
    const row = pendingTestSwap(localStorage, account)
    if (!row) return 'No pending swap for this wallet on Elysium Testnet.'
    const hash = row.hash ?? walletHash?.trim()
    if (clearExpired && !hash) {
      return await tryClearExpiredTestSwap(wallet, account, row) ? expiredSwapMessage
        : 'The previous swap has not expired on-chain, or this wallet still has a transaction processing. Nothing was cleared.'
    }
    if (!publicSwapHash(hash)) return 'Open your wallet history and paste the public swap transaction hash. Do not submit another swap.'
    const [tx, receipt, block] = await Promise.all([
      chain.getTransaction({hash}).catch(()=>null),
      chain.getTransactionReceipt({hash}).catch(()=>null),
      chain.getBlockNumber({cacheTime:0}).catch(()=>null),
    ])
    if (await wallet.getChainId() !== rpc.id || (await wallet.getAddresses())[0]?.toLowerCase() !== account.toLowerCase()) {
      throw new Error('The wallet changed. Switch back to the original account to check this swap.')
    }
    if (tx && !matchesPendingTestSwap(row, account, router, tx)) throw new Error('That transaction does not match the previous swap. Nothing was cleared.')
    if (!tx || !receipt || block === null || receipt.blockNumber + 1n > block || receipt.transactionHash.toLowerCase() !== hash.toLowerCase()) {
      return 'The previous swap is not confirmed yet. Check the same hash again before retrying.'
    }
    localStorage.removeItem(publicSwapMarker(account))
    return receipt.status === 'success' ? 'The previous swap is confirmed.' : 'The previous swap reverted. You can get a fresh quote.'
  })
}
