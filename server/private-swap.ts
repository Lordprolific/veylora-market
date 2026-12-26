import { zeroAddress } from 'viem'
import { vaultPaymentAssets } from '../src/lib/vault-payment-assets.js'

const router = '0x1983ae1ef9310c0e75e75f6cdcaed68ac286189c'
const hex = (v:unknown, bytes:number) => typeof v==='string' && v.length===2+bytes*2 && /^0x[0-9a-f]+$/i.test(v)
const addr = (v:unknown) => hex(v,20) && String(v).toLowerCase()!==zeroAddress
const word = (v:unknown) => hex(v,32)
const qty = (v:unknown, cap=10n**27n) => typeof v==='string' && /^[1-9]\d{0,27}$/.test(v) && BigInt(v)<=cap
const proof = (v:unknown) => typeof v==='string' && v.length>=16386 && v.length<=524290 &&
  v.length%2===0 && /^0x[0-9a-f]+$/i.test(v) && !/^0x535455425051/i.test(v)
const empty='0x'+'00'.repeat(64)
function fields(value:unknown, names:string):value is Record<string,unknown> {
  const keys=names.split(' ')
  return !!value && typeof value==='object' && !Array.isArray(value) &&
    Object.keys(value).length===keys.length && keys.every(key=>Object.prototype.hasOwnProperty.call(value,key))
}
const matches=(v:unknown,a:string)=>typeof v==='string' && v.toLowerCase()===a
// Accept only the pinned Elysium PQ router, one hookless pool and the SDK wire fields.
// Never forward arbitrary calldata, recovery records, account metadata or note secrets.
export function privateSwapRequest(raw:Record<string,unknown>, stable:boolean){
  if(raw.chainId!==99901 || !matches(raw.router,router)) return
  const input=vaultPaymentAssets[stable?'USDC':'HYPE'], output=vaultPaymentAssets[stable?'HYPE':'USDC']
  const {spend,deposit,refund,route,unshieldTx,key}=raw
  if(raw.action==='swapExit'){
    if(!fields(raw,'action chainId router asset key to signature unshieldTx') ||
       !fields(key,'nullifier amountIn outCommitment assetOut amountOut refundCommitment refundAmount routeHash exitKey deadline') ||
       !matches(raw.asset,input.address)||!matches(key.assetOut,output.address)||!addr(raw.to)||!hex(raw.signature,65)||
       !word(unshieldTx)||!word(key.nullifier)||!word(key.outCommitment)||!word(key.refundCommitment)||!word(key.routeHash)||
       !qty(key.amountIn,input.maxAmount)||!qty(key.amountOut,output.maxAmount)||!qty(key.refundAmount,input.maxAmount)||!qty(key.deadline)||BigInt(String(key.refundAmount))>BigInt(String(key.amountIn))||!addr(key.exitKey)) return
    return raw
  }
  const recover=unshieldTx!==undefined
  if(raw.action!=='swap'||!fields(raw,'action chainId router spend deposit refund route exitKey deadline'+(recover?' unshieldTx':''))||
    !fields(spend,'proof root nullifier asset amount')||!fields(deposit,'proof commitment asset amount')||
    !fields(refund,'proof commitment asset amount')||!addr(raw.exitKey)||!qty(raw.deadline)||
    !matches(spend.asset,input.address)||!matches(refund.asset,input.address)||!matches(deposit.asset,output.address)||
    !word(spend.root)||!word(spend.nullifier)||!word(deposit.commitment)||!word(refund.commitment)||
    !qty(spend.amount,input.maxAmount)||!qty(deposit.amount,output.maxAmount)||!qty(refund.amount,input.maxAmount)||
    BigInt(String(refund.amount))>BigInt(String(spend.amount))||deposit.commitment===refund.commitment||!Array.isArray(route)||route.length!==1) return
  const p=route[0]
  if(!fields(p,'currency0 currency1 fee tickSpacing hooks')||p.currency0!==zeroAddress||p.hooks!==zeroAddress||
    !matches(p.currency1,vaultPaymentAssets.USDC.address)||
    !((p.fee===3000 && p.tickSpacing===60)||(p.fee===1500 && p.tickSpacing===15))) return
  if(recover ? !word(unshieldTx)||spend.proof!==empty||deposit.proof!==empty||!proof(refund.proof)
    : !proof(spend.proof)||!proof(deposit.proof)||refund.proof!==empty||BigInt(String(raw.deadline))<=BigInt(Math.floor(Date.now()/1000))) return
  return raw
}
