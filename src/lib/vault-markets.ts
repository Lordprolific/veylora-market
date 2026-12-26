import { createPublicClient, parseAbi, type Address } from 'viem'
import { HYPE_RPC, ELYSIUM_MAINNET_CHAIN_ID } from './hype-vault-config'
import { publicRpc } from './public-rpc'
import { vaultPaymentAssets } from './vault-payment-assets'
import { rates, wad } from './market-math'
import type { Planner } from './vault-series'

// Public reads only. No addresses, scenario values or balances from the user's Vault.
const client=createPublicClient({transport:publicRpc(HYPE_RPC,9000),cacheTime:0})
export const pair='0x180aa783d1cffc984cecb27b710686146a8905db'
const wrapped='0xba876237b0f021a6c6d852d6c26e107997cc5e81'
const receipt='0x248888d396a546a69a188f3deb476964e581e9d0'
export const chamber='0x2a93b31c42f74cf4ed9bbd39623258c5448ed861'
const oracle='0x352432a622880b150ae7bd987b8a6844fafd1037'
export const morpho='0x8410ed2fcec62f4b314b15697f9c5e5524763a10'
const rateModel='0x6f462fdda7037fa5467b205a2ffa0b359fc89c64'
const kinOracle='0x6f5d635bda7bf87df92c9baab04be15210a7f542'
const marketId='0x4bb7df1e48b6fe486059c262f7640866945d2357bc1e07515158e24be0771f97'
const abi=parseAbi([
  'function market(bytes32) view returns (uint128,uint128,uint128,uint128,uint128,uint128)',
  'function price() view returns (uint256)',
  'function borrowRateView((address,address,address,address,uint256),(uint128,uint128,uint128,uint128,uint128,uint128)) view returns (uint256)',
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
export async function readMarket(mode:Planner,kin=false){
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
  if(kin){
    const state=await client.readContract({...base,address:morpho,functionName:'market',args:[marketId]})
    const [deposits,,borrows,,lastUpdate,fee]=state
    if(!lastUpdate||borrows>deposits||fee>wad)throw Error('Market ratios unavailable.')
    const [perSecond,price]=await Promise.all([
      client.readContract({...base,address:rateModel,functionName:'borrowRateView',
        args:[[vaultPaymentAssets.USDC.address,receipt,kinOracle,rateModel,77n*wad/100n],state]}),
      mode==='borrow'?client.readContract({...base,address:kinOracle,functionName:'price'}).catch(()=>null):null
    ])
    const utilization=deposits?borrows*10000n/deposits:0n
    const borrow=perSecond*31536000n*10000n/wad
    const supply=perSecond*31536000n*utilization*(wad-fee)/(wad*wad)
    // Oracle scale = 36 + loan decimals (6) - collateral decimals (18).
    const prices=price?[price/1000000n,price/1000000n]:null
    return {...common,kind:'credit' as const,kin:true,prices,deposits,borrows,cash:deposits-borrows,
      ltv:7700n,threshold:7700n,room:deposits-borrows,utilization,borrow,supply}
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
  return {...common,kind:'credit' as const,kin:false,prices,deposits,borrows,cash,ltv,threshold,room:cash<room?cash:room,...rates(deposits,borrows,rate,slope)}
}
export type Market=Awaited<ReturnType<typeof readMarket>>
