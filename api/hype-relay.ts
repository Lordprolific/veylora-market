import { released, productionSeries } from '../src/lib/vault-series.js'
import { privateSwapRequest } from '../server/private-swap.js'
import { vaultPaymentAssets } from '../src/lib/vault-payment-assets.js'
import { pool, preview } from '../server/preview-network.js'
import { allowRequest, clientKey } from '../server/rate-limit.js'
import { sendJson } from '../server/supabase.js'
import { zeroAddress, isAddress } from 'viem'

type Request = {method?: string; headers: Record<string,string|string[]|undefined>; query?:{vault?:string};body?:unknown}
type Response = {status:(code:number)=>{json:(body:unknown)=>unknown};setHeader:(name:string,value:string)=>unknown}
const endpoint = 'https://www.gloam.trade/api/relay'
const word = (x:unknown) => typeof x==='string' && /^0x[0-9a-f]{64}$/i.test(x)
export function relayRequest(raw:unknown, stable:boolean | 'veylora') {
  const meta = vaultPaymentAssets[stable === 'veylora' ? 'VEYLORA' : stable ? 'USDC' : 'HYPE']
  if (!raw || typeof raw!=='object') return
  const {action,chainId,pool:target,proof,root,nullifier,commitments,asset,to,amount}=raw as Record<string,unknown>
  if((action==='swap'||action==='swapExit') && stable!=='veylora') return privateSwapRequest(raw as Record<string,unknown>,stable)
  if(chainId!==99901 || typeof target!=='string' || target.toLowerCase()!==pool ||
    !word(root)||!word(nullifier)||typeof proof!=='string'||proof.length<516||proof.length>524290||
    proof.length%2!==0||!/^0x[0-9a-f]+$/i.test(proof)||/^0x535455425051/i.test(proof)) return
  const base={action,chainId,pool,proof,root,nullifier}
  if(action==='transfer' && Array.isArray(commitments)&&commitments.length===2&&commitments.every(word)) return {...base,commitments}
  if(action==='unshield' && typeof asset==='string' && asset.toLowerCase()===meta.address &&
    typeof to==='string' && isAddress(to) && to!==zeroAddress && typeof amount==='string' && /^[1-9]\d{0,27}$/.test(amount) &&
    BigInt(amount)<=meta.maxAmount) return {...base,asset,to,amount}
}

export default async function handler(req:Request,res:Response){
  res.setHeader('Cache-Control','private, no-store')
  const fail=(status:number,error:string,code='rejected')=>sendJson(res,status,{ok:false,error,code})
  const stable=req.query?.vault==='veylora'?'veylora':req.query?.vault==='usdc'
  if(!preview() || (req.query?.vault!==undefined&&!stable)) return fail(404,'Preview only.')
  const post=req.method==='POST'
  if(!post && req.method!=='GET') return fail(405,'Use GET or POST.')
  // Never switch off refunds or exits for an already open swap.
  if(post && (req.body as {action?:string})?.action==='swap' && !(req.body as {unshieldTx?:string}).unshieldTx &&
    !released('swap',process.env.VERCEL_ENV==='preview',process.env.VITE_VAULT_SERIES??(process.env.VERCEL_ENV==='production'?productionSeries:undefined)))return fail(403,'Swaps unavailable.')
  const payload=post?relayRequest(req.body,stable):null
  if(post && (!payload || req.headers.origin!=='https://'+req.headers.host || req.headers['content-type']!=='application/json')) return fail(400,'Invalid mainnet request.')
  if(!allowRequest('pq-'+clientKey(req.headers),60))return fail(429,'Try again shortly.')
  try {
    const upstream=await fetch(endpoint,{method:req.method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(50000),
      ...(post?{headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{})})
    const result=await upstream.json()
    if(!post){
      const network=result.networks?.find((n:{chainId:number})=>n.chainId===99901)
      if(!upstream.ok||!network)return fail(503,'Payment relay unavailable.')
      return sendJson(res,200,{networks:[{...network,pool,asset:stable==='veylora'?'VEYLORA':stable?'USDC':'HYPE'}]})
    }
    if(upstream.ok&&result.ok&&word(result.hash))return sendJson(res,200,{ok:true,hash:result.hash})
    if(['invalid_proof','rejected','relay_busy','relay_paused','relay_unavailable'].includes(result.code))
      return fail(400,'The payment relay declined this operation.',result.code)
  } catch { /* A lost reply must leave the journal pending. */ }
  return fail(503,'Relay status unknown. Check before retrying.','maybe_sent')
}
