import { selectTestnetVaultEnv } from '../server/testnet-vault-request.js'
import { isAddress } from 'viem'
import { allowRequest, clientKey } from '../server/rate-limit.js'
import { sendJson, serviceClient } from '../server/supabase.js'

const claimShareId = /^[0-9a-f]{64}$/
const claimShareBox = /^[A-Za-z0-9_-]{64,8100}$/

type Request = { method?: string; body?: unknown; query?: { vault?: string | string[] }; headers?: Record<string,string|string[]|undefined> }
type Response = { status:(code:number)=>{json:(body:unknown)=>unknown}; setHeader?:(name:string,value:string)=>unknown }

export default async function handler(req:Request,res:Response) {
  res.setHeader?.('Cache-Control','private, no-store')
  res.setHeader?.('X-Content-Type-Options','nosniff')
  const env = selectTestnetVaultEnv(req.query?.vault)
  if (!env) return sendJson(res, 404, { error: 'This testnet Vault route is not enabled.' })
  res.setHeader?.('X-Robots-Tag','noindex, nofollow')
  const error = (status:number, message:string) => sendJson(res,status,{ok:false,error:message})
  if (req.method !== 'POST') return error(405,'Use POST.')
  const h=req.headers
  if (typeof h?.host !== 'string' || h.origin !== 'https://'+h.host ||
      typeof h['content-type'] !== 'string' || h['content-type'].split(';')[0] !== 'application/json' ||
      h.cookie !== undefined || h.authorization !== undefined ||
      Number(h['content-length'] ?? 0) > 8400) return error(403,'A credential-free same-origin request is required.')
  const { id, box } = (req.body ?? {}) as { id?:unknown; box?:unknown }
  if (typeof id !== 'string' || !claimShareId.test(id) ||
      (box !== undefined && (typeof box !== 'string' || !claimShareBox.test(box)))) return error(400,'Invalid claim record.')
  if (!allowRequest('testnet-claim-link:'+(box===undefined?'read:':'write:')+clientKey(h),box===undefined?30:8)) {
    res.setHeader?.('Retry-After','60')
    return error(429,'Claim links are busy right now.')
  }
  if (env.TESTNET_VAULT_NAMESPACE === 'usdc' && env.HYPE_RELAY_PASS_ENABLED !== 'true') return error(503,'Claim links are unavailable.')
  const pool=env.HYPE_VAULT_ADDRESS?.toLowerCase()
  // The deployment is for the current Elysium Testnet Vault only.
  if (env.HYPE_RELAY_FUNCTION_ENABLED !== 'true' || !pool || !isAddress(pool)) return error(503,'Claim links are unavailable.')
  try {
    const db=serviceClient()
    if (typeof box === 'string') {
      const saved=await db.rpc('hype_testnet_claim_link_store',{p_pool:pool,p_id:id,p_box:box})
      if (saved.error || saved.data !== true) return error(503,'Short link unavailable.')
      return sendJson(res,200,{ok:true})
    }
    const found=await db.from('hype_testnet_claim_links').select('box').eq('pool',pool).eq('id',id).maybeSingle()
    if (found.error) throw found.error
    if (!found.data) return error(404,'Claim link not found.')
    return sendJson(res,200,{ok:true,box:found.data.box})
  } catch {
    return error(503,'Claim links are unavailable.')
  }
}
