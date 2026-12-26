import { refundAmountFor, quoteSwap, relayStatus, SwapRefusedError, type SwapQuote, type SwapIntent, type SwapRecovery, type SwapOutcome } from '@gloamtrade/sdk'
import { createPublicClient, formatUnits, type Address } from 'viem'
import { HYPE_RPC, readHypeVaultConfig, ELYSIUM_MAINNET_CHAIN_ID as chainId } from './hype-vault-config.js'
import { publicRpc } from './public-rpc.js'
import { testnetVaultApi } from './testnet-vault-route.js'
import { vaultPaymentAssets, parseVaultPaymentAmount } from './vault-payment-assets.js'

export type SwapSide = 'USDC'|'HYPE'
export const opposite=(from:SwapSide)=>from==='HYPE'?'USDC':'HYPE'
export const displayUnits=(amount:bigint,side:SwapSide)=>formatUnits(amount,vaultPaymentAssets[side].decimals)
export const swapRouter='0x1983ae1ef9310c0e75e75f6cdcaed68ac286189c'
export const swapPool=readHypeVaultConfig().pool.toLowerCase()
export const isFinal=(status:SwapOutcome['state'])=>['swapped','refunded','closed'].includes(status)
export function checkRecord(rec:SwapRecovery,from:SwapSide){
  if(rec.chainId!==chainId||rec.router.toLowerCase()!==swapRouter||rec.pool.toLowerCase()!==swapPool||
    rec.spent.asset.toLowerCase()!==vaultPaymentAssets[from].address||rec.refund.asset.toLowerCase()!==vaultPaymentAssets[from].address||
    rec.out.asset.toLowerCase()!==vaultPaymentAssets[opposite(from)].address) throw Error('Wrong swap network, router or Vault.')
}
export function reviewQuote(q:SwapQuote,from:SwapSide,amount:bigint,now=Date.now()){
  if(q.stop) throw new SwapRefusedError(q.stop)
  if(q.chainId!==chainId||q.pool.toLowerCase()!==swapPool||q.router.toLowerCase()!==swapRouter||
    q.via!=='relay'||q.assetIn.toLowerCase()!==vaultPaymentAssets[from].address||
    q.assetOut.toLowerCase()!==vaultPaymentAssets[opposite(from)].address||amount!==q.amountIn||amount<=0n||
    amount>vaultPaymentAssets[from].maxAmount||q.plan.amountOut<=0n||
    !Number.isFinite(q.quotedAt)||now<q.quotedAt||now-q.quotedAt>=30000)
    throw Error('Refresh the quote for this Vault entry.')
  if(q.plan.amountOut>vaultPaymentAssets[opposite(from)].maxAmount) throw Error('Output exceeds the receiving Vault limit. Choose a smaller entry.')
  if(q.plan.impactBps==null||!Number.isSafeInteger(q.plan.impactBps)||q.plan.impactBps>200) throw Error('Price impact is unknown or above 2%.')
}
export function checkSwapPlan(intent:SwapIntent,q:SwapQuote,from:SwapSide){
  checkRecord(intent.recovery,from)
  if(intent.plan.amountIn!==q.amountIn||intent.plan.amountOut<q.plan.amountOut||intent.plan.feeBps!==q.feeBps||
    intent.plan.amountOut>vaultPaymentAssets[opposite(from)].maxAmount||
    intent.plan.impactBps==null||!Number.isSafeInteger(intent.plan.impactBps)||intent.plan.impactBps>200) throw Error('The price or fee changed. Request another quote.')
}
export function swapStatus(status:SwapOutcome['state']){
  return ({
    pending:'Waiting for network confirmation. Check again before spending this entry.',
    swapped:'Swap confirmed. Open the receiving Vault in this browser.',
    refunded:'Refund confirmed in the original Vault.',
    closed:'Entry spent. No swap output or refund detected. Check your activity.',
    expired:'Expired. Move this entry to a fresh note by sending it to your own receive tag, then check again.',
    reverted:'Reverted. Move this entry to a fresh note by sending it to your own receive tag, then check again.',
    refund_ready:'Funds are waiting in escrow. Return them to this Vault.',
    exit_ready:'A private refund cannot fit. A public recovery to your connected wallet is available.'
  })[status]
}
export async function priceEntry(from:SwapSide,value:string){
  const amountIn=parseVaultPaymentAmount(value.trim(),from).units
  const client=createPublicClient({transport:publicRpc(HYPE_RPC,20000)})
  const url=(typeof window==='undefined'?'https://veyloramarket.xyz':'')+testnetVaultApi('hype-relay',from)
  const networks=await relayStatus({url,fetch:(input,init)=>fetch(input,{...init,credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)})})
  const status=networks.find(n=>n.chainId===chainId) as (typeof networks[number]&{asset?:string;pool?:Address})|undefined
  if(!status?.enabled||!status.relayer||status.gasHigh||status.lowBalance||status.asset!==from||status.pool?.toLowerCase()!==swapPool)
    throw Error('The swap relay is unavailable. Try again shortly.')
  const q=await quoteSwap({client,chainId,pool:status.pool,via:'relay',assetIn:vaultPaymentAssets[from].address,
    assetOut:vaultPaymentAssets[opposite(from)].address,amountIn,relayStatus:status})
  reviewQuote(q,from,amountIn)
  return q
}

// All fields are local SDK output. Validate the wire request against the selected
// entry and both recoverable secrets before any proof leaves the browser.
export function bindSwap(intent:SwapIntent,input:{nullifier:string;amountWei:string},from:SwapSide){
  const rec=intent.recovery
  checkRecord(rec,from)
  const body=intent.relay.body
  const matches=(raw:unknown,entry:typeof rec.out)=>{
    const d=raw as {commitment:string;amount:bigint;asset:string}|undefined
    return d?.commitment===entry.commitment&&d.asset.toLowerCase()===entry.asset.toLowerCase()&&d.amount===BigInt(entry.amountWei)
  }
  const spend=body.spend as {asset:string;amount:bigint;nullifier:string}
  if(intent.relay.action!=='swap'||body.chainId!==chainId||String(body.router).toLowerCase()!==swapRouter||
    rec.routerVersion!==3||!rec.info.exitKey||rec.info.exitKey!==body.exitKey||!rec.info.deadline||
    rec.info.deadline!==String(body.deadline)||rec.spent.nullifier.toLowerCase()!==input.nullifier.toLowerCase()||
    rec.spent.amount!==input.amountWei||rec.info.amountIn!==input.amountWei||
    spend.nullifier!==rec.spent.nullifier||spend.amount!==BigInt(input.amountWei)||spend.asset.toLowerCase()!==rec.spent.asset.toLowerCase()||
    rec.out.commitment===rec.refund.commitment||rec.out.commitment!==rec.info.out.commitment||
    rec.out.amountWei!==rec.info.out.amount||BigInt(rec.out.amountWei)!==intent.plan.amountOut||
    BigInt(rec.refund.amountWei)!==refundAmountFor(spend.amount,intent.plan.feeBps)||
    !matches(body.deposit,rec.out)||!matches(body.refund,rec.refund))
    throw Error('Swap recovery does not match this transaction. Nothing sent.')
}
