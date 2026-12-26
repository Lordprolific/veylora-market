import { createPublicClient, parseAbi, type Address } from 'viem'
import { HYPE_RPC, ELYSIUM_MAINNET_CHAIN_ID } from './hype-vault-config'
import { publicRpc } from './public-rpc'
import { vaultPaymentAssets } from './vault-payment-assets'
import { rates } from './market-math'
import type { Planner } from './vault-series'

// Public reads only. No addresses, scenario values or balances from the user's Vault.
const client=createPublicClient({transport:publicRpc(HYPE_RPC,9000),cacheTime:0})
export const pair='0x180aa783d1cffc984cecb27b710686146a8905db'
const wrapped='0xba876237b0f021a6c6d852d6c26e107997cc5e81'
const receipt='0x248888d396a546a69a188f3deb476964e581e9d0'
export const chamber='0x2a93b31c42f74cf4ed9bbd39623258c5448ed861'
const oracle='0x352432a622880b150ae7bd987b8a6844fafd1037'
const abi=parseAbi([
  'function slot0() view returns (uint160)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function liquidity() view returns (uint128)',
  'function totalDeposits() view returns (uint256)',
  'function totalBorrows() view returns (uint256)',
  'function baseRateBps() view returns (uint256)',
  'function slopeRateBps() view returns (uint256)',
  'function maxLtvBps() view returns (uint256)',
  'function liqThresholdBps() view returns (uint256)',
  'function borrowCap() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
  'function getBorrowPrice(address) view returns (uint256)',
  'function getLiquidationPrice(address) view returns (uint256)'
])
export async function readMarket(mode:Planner){
  const [id,block]=await Promise.all([client.getChainId(),client.getBlock()])
  if(id!==ELYSIUM_MAINNET_CHAIN_ID||block.number===null||Math.abs(Date.now()/1000-Number(block.timestamp))>180)
    throw Error('Cannot verify a recent Elysium block.')
  const blockNumber=block.number
  const base={abi,blockNumber}
  const common={block:blockNumber.toString(),time:Number(block.timestamp)*1000}
  if(mode==='stake'){
    const pool={...base,address:pair as Address}
    const [a,b,sqrt,liquidity]=await Promise.all([
      client.readContract({...pool,functionName:'token0'}),client.readContract({...pool,functionName:'token1'}),
      client.readContract({...pool,functionName:'slot0'}),client.readContract({...pool,functionName:'liquidity'})])
    if([a.toLowerCase(),b.toLowerCase()].sort().join()!==[receipt,wrapped].sort().join()||!sqrt||!liquidity)
      throw Error('HYPE pair or active liquidity could not be verified.')
    return {...common,kind:'stake' as const,sqrt,hypeFirst:a.toLowerCase()===wrapped}
  }
  const read=(functionName:'totalDeposits'|'totalBorrows'|'baseRateBps'|'slopeRateBps'|'maxLtvBps'|'liqThresholdBps'|'borrowCap')=>
    client.readContract({...base,address:chamber,functionName})
  const [cash,deposits,borrows,rate,slope,cap,ltv,threshold]=await Promise.all([
    client.readContract({...base,address:vaultPaymentAssets.USDC.address,functionName:'balanceOf',args:[chamber]}),
    read('totalDeposits'),read('totalBorrows'),read('baseRateBps'),read('slopeRateBps'),read('borrowCap'),read('maxLtvBps'),read('liqThresholdBps')])
  if(!ltv||ltv>=threshold||threshold>10000n)throw Error('Market ratios unavailable.')
  const room=cap>borrows?cap-borrows:0n
  const prices=mode==='borrow'?await Promise.all([
    client.readContract({...base,address:oracle,functionName:'getBorrowPrice',args:[receipt]}),
    client.readContract({...base,address:oracle,functionName:'getLiquidationPrice',args:[receipt]})
  ]).catch(()=>null):null
  return {...common,kind:'credit' as const,prices,deposits,borrows,cash,ltv,threshold,room:cash<room?cash:room,...rates(deposits,borrows,rate,slope)}
}
export type Market=Awaited<ReturnType<typeof readMarket>>
