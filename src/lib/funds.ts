import { proofContext, readFundsSignals, FIELD_PRIME, fieldToHex, buildFundsWitness, type FundsNoteInput } from '@gloamtrade/sdk'
import { parseUnits, type Address, type Hex } from 'viem'
import { vaultPaymentAssets, type VaultPaymentAsset } from './vault-payment-assets.ts'

export type Terms={pool:Address;chainId:number;symbol:VaultPaymentAsset;amount:string;verifier:string}
type FetchPin=(file:string,pin:string)=>Promise<Uint8Array>
type CheckState=(root:Hex,inputs:Hex[])=>Promise<boolean>
export function threshold(t:Terms) {
  const decimals=vaultPaymentAssets[t.symbol].decimals
  if(!/^[A-Za-z0-9][A-Za-z0-9 ._:@-]{5,79}$/.test(t.verifier)||t.verifier.trim()!==t.verifier)throw Error('Enter a unique deal reference of 6 to 80 characters.')
  if(!/^\d{1,12}(\.\d+)?$/.test(t.amount)||(t.amount.split('.')[1]?.length??0)>decimals||parseUnits(t.amount,decimals)<=0n)throw Error('Check the minimum amount.')
  return parseUnits(t.amount,decimals)
}
// Mainnet ceremony only. Source: gloamtrade/gloam app/src/lib/proofs/artifacts.ts
export async function makeFunds(t:Terms,notes:FundsNoteInput[],load:FetchPin,check:CheckState) {
  const expiresAt=Math.floor(Date.now()/1000)+900
  const context=proofContext({...t,kind:'funds',expiresAt})
  const witness=await buildFundsWitness({asset:vaultPaymentAssets[t.symbol].address,threshold:threshold(t),context,notes})
  if(witness.blocker)throw Error(witness.blocker)
  const [wasm,key,{groth16}]=await Promise.all([
    load('funds.wasm','92107909cf3beed082adfadc26195c450e071a8350632f38ef9f8aca40cac1eb'),
    load('final/funds_final.zkey','e3fadcf8ce4aeaf07a6a96c2b74b6774ae0a8ba3c1aa4496a033c69f81b54228'),
    import('snarkjs')
  ])
  const {proof,publicSignals}=await groth16.fullProve(witness.circomInput,wasm,key)
  if(JSON.stringify(publicSignals)!==JSON.stringify(witness.publicSignals))throw Error('Unexpected proof output.')
  const result=JSON.stringify({format:'VeyLora-funds-1',expiresAt,proof,publicSignals})
  await checkFunds(result,t,load,check)
  return result
}
export function inspectFunds(raw:string,t:Terms,now=Math.floor(Date.now()/1000)){
  if(raw.length>8192)throw Error('Invalid proof size.')
  const {format,expiresAt,proof,publicSignals}=JSON.parse(raw)
  if(format!=='VeyLora-funds-1'||!Number.isSafeInteger(expiresAt)||expiresAt<=now||expiresAt>now+900) throw Error('Expired or invalid proof.')
  if(!Array.isArray(publicSignals)||publicSignals.length!==8||!publicSignals.every(s=>typeof s==='string' && /^(0|[1-9]\d{0,76})$/.test(s)&&BigInt(s)<FIELD_PRIME))throw Error('Invalid proof fields.')
  const s=readFundsSignals(publicSignals)
  const inputs=s.nullifiers.filter(n=>n!==0n)
  if(!inputs.length||new Set(inputs).size!==inputs.length||s.asset!==BigInt(vaultPaymentAssets[t.symbol].address)||s.threshold!==threshold(t)||
     s.context!==proofContext({...t,kind:'funds',expiresAt}))throw Error('Proof does not match the requested terms.')
  return {proof,publicSignals,expiresAt,root:fieldToHex(s.root),inputs:inputs.map(n=>fieldToHex(n))}
}
export async function checkFunds(raw:string,t:Terms,load:FetchPin,check:CheckState){
  const p=inspectFunds(raw,t)
  const key=await load('final/funds_vkey.json','aef4f1d41c28f9883e5c19cf40ba4cbab81af5d3abe208924afb558528f85241')
  const {groth16}=await import('snarkjs')
  if(!await groth16.verify(JSON.parse(new TextDecoder().decode(key)),p.publicSignals,p.proof))throw Error('Invalid proof.')
  if(!await check(p.root,p.inputs)||p.expiresAt<=Date.now()/1000)throw Error('Expired, spent or unknown funds.')
  return p.expiresAt
}
