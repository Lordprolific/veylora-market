import { selectTestnetVaultEnv } from '../server/testnet-vault-request.js'
import { hostedTestnetVaultAsset } from '../server/testnet-vault-asset.js'
import { isAddress } from 'viem'
import { allowRequest, clientKey } from '../server/rate-limit.js'
import { relayPassKey, relayPassEnabled } from '../server/hype-relay-pass-config.js'
import { passModulusBits, readPassHex, signBlindedRelayPass } from '../src/lib/hype-relay-pass.js'
import { authenticatedUser, bearerToken, sendJson, serviceClient, SupabaseRequestError } from '../server/supabase.js'

type Request = { method?: string; body?: unknown; query?: { vault?: string | string[] }; headers?: Record<string,string|string[]|undefined> }
type Response = { status:(code:number)=>{json:(body:unknown)=>unknown};setHeader?:(name:string,value:string)=>unknown }

export default async function handler(req:Request,res:Response) {
  res.setHeader?.('Cache-Control','no-store')
  if (process.env.VERCEL_GIT_COMMIT_REF === 'dot/usdc-dual-vault-candidate') return sendJson(res,404,{error:'Preview uses a third-party relay.'})
  const env = selectTestnetVaultEnv(req.query?.vault)
  if (!env) return sendJson(res, 404, { error: 'This testnet Vault route is not enabled.' })
  const reply = (status:number,error:string) => sendJson(res,status,{ok:false,error})
  if (!relayPassEnabled(env)) return reply(404,'Relay passes are not enabled.')
  if (req.method !== 'POST') return reply(405,'Use POST.')
  if (typeof req.headers?.host !== 'string' || req.headers.origin !== 'https://' + req.headers.host ||
      typeof req.headers['content-type'] !== 'string' || req.headers['content-type'].split(';')[0] !== 'application/json') {
    return reply(403,'Relay passes require same-origin HTTPS.')
  }
  if (!allowRequest('hype-relay-pass:' + clientKey(req.headers),6)) {
    res.setHeader?.('Retry-After','60')
    return reply(429,'Too many requests right now. Try again in a minute.')
  }
  const token = bearerToken(req.headers)
  if (!token) return reply(401,'Verify your test wallet before requesting passes.')
  const blinded = (req.body as {blinded?:unknown}|null)?.blinded
  if (!Array.isArray(blinded) || blinded.length !== 4 || new Set(blinded).size !== 4) return reply(400,'Invalid relay pass batch.')
  try { for (const item of blinded) readPassHex(item,passModulusBits/8) }
  catch { return reply(400,'Invalid relay pass batch.') }
  try {
    hostedTestnetVaultAsset(env)
    const pool = env.HYPE_VAULT_ADDRESS
    if (!pool || !isAddress(pool)) return reply(503,'Relay passes are unavailable.')
    const db=serviceClient()
    const user=await authenticatedUser(db,token)
    const linked=await db.from('elysium_identities').select('identity_address').eq('user_id',user.id).maybeSingle()
    const wallet=linked.data?.identity_address
    if (linked.error || typeof wallet !== 'string' || !isAddress(wallet) ||
        (env.VERCEL_ENV !== 'production' &&
         !env.HYPE_RELAY_PREVIEW_WALLETS?.split(',').some(entry=>entry.trim().toLowerCase()===wallet.toLowerCase()))) {
      return reply(403,'This test wallet is not allowed to request relay passes.')
    }
    const key=await relayPassKey(pool,'private',env)
    // Blind passes are shared across private testnet operations. Refill on
    // demand without keeping a daily counter or linking issuance to a spend.
    const signatures=await Promise.all(blinded.map(item=>signBlindedRelayPass(key,item)))
    return sendJson(res,200,{ok:true,signatures})
  } catch(error) {
    return error instanceof SupabaseRequestError ? reply(401,'Verify your test wallet before requesting passes.') : reply(503,'Relay passes are unavailable.')
  }
}
