import { createHmac } from 'node:crypto'
import { isAddress } from 'viem'
import { allowRequest, clientKey } from '../server/rate-limit.js'
import { relayPassKey, relayPassEnabled } from '../server/hype-relay-pass-config.js'
import { passModulusBits, readPassHex, signBlindedRelayPass } from '../src/lib/hype-relay-pass.js'
import { authenticatedUser, bearerToken, sendJson, serviceClient, SupabaseRequestError } from '../server/supabase.js'

type Request = { method?: string; body?: unknown; headers?: Record<string,string|string[]|undefined> }
type Response = { status:(code:number)=>{json:(body:unknown)=>unknown};setHeader?:(name:string,value:string)=>unknown }

export default async function handler(req:Request,res:Response) {
  res.setHeader?.('Cache-Control','no-store')
  const reply = (status:number,error:string) => sendJson(res,status,{ok:false,error})
  if (!relayPassEnabled()) return reply(404,'Relay passes are not enabled.')
  if (req.method !== 'POST') return reply(405,'Use POST.')
  if (typeof req.headers?.host !== 'string' || req.headers.origin !== 'https://' + req.headers.host ||
      typeof req.headers['content-type'] !== 'string' || req.headers['content-type'].split(';')[0] !== 'application/json') {
    return reply(403,'Relay passes require same-origin HTTPS.')
  }
  if (!allowRequest('hype-relay-pass:' + clientKey(req.headers),6)) return reply(429,'Too many pass requests.')
  const token = bearerToken(req.headers)
  if (!token) return reply(401,'Verify your test wallet before requesting passes.')
  const blinded = (req.body as {blinded?:unknown}|null)?.blinded
  if (!Array.isArray(blinded) || blinded.length !== 4 || new Set(blinded).size !== 4) return reply(400,'Invalid relay pass batch.')
  try { for (const item of blinded) readPassHex(item,passModulusBits/8) }
  catch { return reply(400,'Invalid relay pass batch.') }
  try {
    const pool = process.env.HYPE_VAULT_ADDRESS
    const secret = process.env.HYPE_RELAY_PASS_QUOTA_KEY
    if (!pool || !isAddress(pool) || !secret || !/^[a-f0-9]{64}$/.test(secret)) return reply(503,'Relay passes are unavailable.')
    const db=serviceClient()
    const user=await authenticatedUser(db,token)
    const linked=await db.from('elysium_identities').select('identity_address').eq('user_id',user.id).maybeSingle()
    const wallet=linked.data?.identity_address
    if (linked.error || typeof wallet !== 'string' || !isAddress(wallet) ||
        (process.env.VERCEL_ENV !== 'production' &&
         !process.env.HYPE_RELAY_PREVIEW_WALLETS?.split(',').some(entry=>entry.trim().toLowerCase()===wallet.toLowerCase()))) {
      return reply(403,'This test wallet is not allowed to request relay passes.')
    }
    const key=await relayPassKey(pool,'private')
    const bucket=createHmac('sha256',Buffer.from(secret,'hex'))
      .update('veylora-relay-pass-issuance:' + new Date().toISOString().slice(0,10) + ':' + wallet.toLowerCase()).digest('hex')
    const reserved=await db.rpc('hype_relay_pass_reserve',{p_bucket:bucket,p_count:4})
    if (reserved.error) return reply(503,'Relay passes are unavailable.')
    if (reserved.data !== true) return reply(429,'This wallet has already requested its daily relay passes.')
    const signatures=await Promise.all(blinded.map(item=>signBlindedRelayPass(key,item)))
    return sendJson(res,200,{ok:true,signatures})
  } catch(error) {
    return error instanceof SupabaseRequestError ? reply(401,'Verify your test wallet before requesting passes.') : reply(503,'Relay passes are unavailable.')
  }
}
