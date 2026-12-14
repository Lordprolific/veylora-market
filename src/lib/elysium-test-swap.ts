import { publicRpc, networkMessage } from './public-rpc.ts'
import { createPublicClient, createWalletClient, custom, decodeFunctionData, defineChain, encodeFunctionData, erc20Abi, formatUnits, encodeAbiParameters, parseAbiParameters, zeroAddress, keccak256, parseAbi, parseUnits, type Address, type EIP1193Provider } from 'viem'
import { HYPE_RPC } from './hype-vault-config'
import type { Provider } from './elysium-market-auth'
import { matchesPendingTestSwap, pendingTestSwap, publicSwapHash, publicSwapMarker, type PendingTestSwap } from './testnet-swap-recovery'
import { vaultPaymentAssets } from './vault-payment-assets'

const rpc = defineChain({ id: 99901, name: 'Elysium Mainnet', testnet: false, nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 }, rpcUrls: { default: { http: [HYPE_RPC] } } })
// Uniswap Universal Router 2.1.2, V4Quoter and Permit2 on Elysium 99901.
const router = '0xa13f7611115752deb2b13813bdde16a5073e4b45'
const quoter = '0x379f556c5a748bd7cc9baf0f7a344094ac1814f5'
const permit = '0x000000000022D473030F116dDEE9F6B43aC78BA3'
const usdc = vaultPaymentAssets.USDC.address
const key = [zeroAddress,usdc,3000,60,zeroAddress] as const
const abi = parseAbi(['function execute(bytes,bytes[],uint256) payable'])
const quoteAbi = parseAbi(['function quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes)) returns (uint256,uint256)'])
const approvalAbi = parseAbi(['function approve(address token,address spender,uint160 amount,uint48 expiration)'])
export function swapInput(q: TestSwapQuote) {
  const native = q.from==='HYPE'
  const swap=encodeAbiParameters(parseAbiParameters('((address,address,uint24,int24,address),bool,uint128,uint128,bytes)'),[[key,native,q.amount,q.min,'0x']])
  const settle=encodeAbiParameters(parseAbiParameters('address,uint256'),[native?zeroAddress:usdc,q.amount])
  const take=encodeAbiParameters(parseAbiParameters('address,uint256'),[native?usdc:zeroAddress,q.min])
  // SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL. Output goes to the signing caller.
  return encodeAbiParameters(parseAbiParameters('bytes,bytes[]'),['0x060c0f',[swap,settle,take]])
}
const chain = createPublicClient({chain: rpc, transport: publicRpc(HYPE_RPC, 20_000)})
export type SwapSide = 'HYPE' | 'USDC'
export type TestSwapQuote = { from: SwapSide; amount: bigint; out: bigint; min: bigint; expires: number }
export function swapAmount(value: string, asset: SwapSide) {
  const places = vaultPaymentAssets[asset].decimals
  if (!(new RegExp('^\\d{1,3}(?:\\.\\d{1,' + places + '})?$')).test(value)) throw new Error('Enter a valid mainnet amount.')
  const amount = parseUnits(value, places)
  const cap = parseUnits(asset === 'HYPE' ? '0.01' : '10', places)
  if (amount <= 0n || amount > cap) throw new Error('The preview limit is 0.01 HYPE or 10 USDC per swap.')
  return amount
}
export function swapOutput(q: TestSwapQuote, min = false) {
  return formatUnits(min ? q.min : q.out, q.from === 'HYPE' ? 6 : 18)
}
export const testSwapQuoteEnabled = true
const swapWritesEnabled = true
async function verifyRoute() {
  const [id,r,v,p]=await Promise.all([chain.getChainId(),chain.getCode({address:router}),chain.getCode({address:quoter}),chain.getCode({address:permit})])
  if(id!==rpc.id||!r||!v||!p||
    keccak256(r)!=='0x1a7af429c3883cbf53ec7e54fad35a99232faffe04505efb971a799a993ca6a8'||
    keccak256(v)!=='0x469aa0c619f9e32d2e75aaf4e6d86c2d3ddeb43349936a912b4e0bd49fef7e9f'||
    keccak256(p)!=='0xecc8810a534829aab9326a3f868a21ed05f1c62b57dcc82429c8a78b3a27cfdc')
    throw new Error('Elysium swap contracts could not be verified.')
}
export async function quoteTestnetSwap(from: SwapSide, text: string): Promise<TestSwapQuote> {
  const amount = swapAmount(text.trim(), from)
  await verifyRoute()
  const {result:[out]}=await chain.simulateContract({address:quoter,abi:quoteAbi,functionName:'quoteExactInputSingle',args:[[key,from==='HYPE',amount,'0x']]})
  if(out<100n) throw new Error('No usable quote is available for that amount.')
  return { from, amount, out, min: out * 99n / 100n, expires: Date.now() + 120_000 }
}
const gasMessage = (from: SwapSide) => from === 'HYPE'
  ? 'Not enough HYPE on Elysium Mainnet to cover the swap and gas. Bridge HYPE to Elysium or lower the swap amount.'
  : 'Keep some HYPE on Elysium Mainnet for gas, even when swapping USDC.'

export function checkSwapGasBalance(from: SwapSide, amount: bigint, balance: bigint) {
  if (balance === 0n || (from === 'HYPE' && balance <= amount)) throw new Error(gasMessage(from))
}

export function swapErrorMessage(error: Error, from: SwapSide) {
  if (/(insufficient funds|gas \* gas fee \+ value|exceeds the balance of the account)/i.test(error.message)) return gasMessage(from)
  return networkMessage(error) ?? error.message.split('\n')[0].slice(0, 240)
}

export const testSwapCanSubmit = swapWritesEnabled
export async function submitTestnetSwap(q: TestSwapQuote, provider: Provider, account: Address) {
  if (!swapWritesEnabled || !navigator.locks) throw new Error('Swap submissions are not enabled in this preview.')
  return navigator.locks.request('veylora:public-swap:99901:' + account.toLowerCase(), async () => {
    const wallet = createWalletClient({chain: rpc, account, transport: custom(provider as unknown as EIP1193Provider, { retryCount: 0 })})
    const check = async () => {
      if (Date.now() >= q.expires) throw new Error('The quote expired. Request a new quote.')
      if (await wallet.getChainId() !== rpc.id || (await wallet.getAddresses())[0]?.toLowerCase() !== account.toLowerCase()) {
        throw new Error('Reconnect the original wallet on Elysium Mainnet.')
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
      const allowance = () => chain.readContract({ address: usdc, abi: erc20Abi, functionName: 'allowance', args: [account, permit] })
      if (await allowance() < q.amount) {
        const approval = await chain.simulateContract({ account, address: usdc, abi: erc20Abi, functionName: 'approve', args: [permit, q.amount] })
        if (!approval.result) throw new Error('USDC rejected the approval.')
        await check()
        const hash = await wallet.writeContract(approval.request)
        if ((await chain.waitForTransactionReceipt({ hash, timeout: 30_000 })).status !== 'success' || await allowance() < q.amount) {
          throw new Error('USDC approval was not confirmed.')
        }
      }
      await check()
      const approval = await chain.simulateContract({account,address:permit,abi:approvalAbi,functionName:'approve',
        args:[usdc,router,q.amount,Math.floor(q.expires/1000)]})
      await check()
      const hash = await wallet.writeContract(approval.request)
      if ((await chain.waitForTransactionReceipt({hash,timeout:45000})).status!=='success') throw new Error('Permit2 approval was not confirmed.')
    }
    await check()
    const args = ['0x10',[swapInput(q)],BigInt(Math.floor(q.expires/1000))] as const
    const value = q.from==='HYPE'?q.amount:0n
    let record: PendingTestSwap | undefined
    async function sign() {
      const prepared = await chain.simulateContract({account,address:router,abi,functionName:'execute',args,value})
      await check()
      record = {data:encodeFunctionData({abi,functionName:'execute',args}),value:value.toString()}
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
    return call.args[0]==='0x10' && confirmedTime>call.args[2]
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
  const wallet = createWalletClient({ chain: rpc, transport: custom(provider as unknown as EIP1193Provider, { retryCount: 0 }) })
  const [account] = await wallet.getAddresses()
  if (!account || await wallet.getChainId() !== rpc.id) throw new Error('Open the original wallet account on Elysium Mainnet.')
  return navigator.locks.request('veylora:public-swap:99901:' + account.toLowerCase(), async () => {
    const row = pendingTestSwap(localStorage, account)
    if (!row) return 'No pending swap for this wallet on Elysium Mainnet.'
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
