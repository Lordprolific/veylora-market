import { selectTestnetVaultEnv } from '../server/testnet-vault-request.js'
import { hostedTestnetVaultAsset } from '../server/testnet-vault-asset.js'
import { allowRequest, clientKey } from '../server/rate-limit.js'
import { relayPassEnabled } from '../server/hype-relay-pass-config.js'
import { sendJson, serviceClient } from '../server/supabase.js'

type Request = { method?: string; query?: { after?: string | string[]; vault?: string | string[] }; headers?: Record<string, string | string[] | undefined> }
type Response = { status:(code: number)=>{json:(body: unknown)=>unknown}; setHeader?:(name: string,value: string)=>unknown }
export default async function handler(req: Request, res: Response) {
  res.setHeader?.('Cache-Control', 'no-store')
  res.setHeader?.('X-Content-Type-Options', 'nosniff')
  const env = selectTestnetVaultEnv(req.query?.vault)
  if (!env) return sendJson(res, 404, { error: 'This testnet Vault route is not enabled.' })
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Use GET.' })
  if (req.headers?.authorization || req.headers?.cookie) return sendJson(res, 400, { error: 'Do not send account or wallet credentials.' })
  const after = req.query?.after ?? '0'
  if (typeof after !== 'string' || !/^\d{1,10}$/.test(after) || Number(after) > 2147483647) {
    return sendJson(res, 400, { error: 'Invalid inbox cursor.' })
  }
  try { hostedTestnetVaultAsset(env) } catch { return sendJson(res, 503, { error: 'Private invoice delivery is unavailable.' }) }
  const pool = env.HYPE_VAULT_ADDRESS?.toLowerCase()
  if (!pool || !/^0x[0-9a-f]{40}$/.test(pool) || env.HYPE_RELAY_FUNCTION_ENABLED !== 'true' || !relayPassEnabled(env)) {
    return sendJson(res, 503, { error: 'Private invoice delivery is unavailable.' })
  }
  if (!allowRequest('hype-inbox:' + clientKey(req.headers), 90)) {
    return sendJson(res, 429, { error: 'Inbox busy. Try again shortly.' })
  }
  try {
    const result = await serviceClient().from('hype_testnet_invoice_delivery').select('id,tx_hash,ticket')
      .eq('pool', pool).gt('id', Number(after)).order('id').limit(24)
    if (result.error) throw result.error
    return sendJson(res, 200, { pool, entries: result.data })
  } catch {
    return sendJson(res, 503, { error: 'Private invoice delivery is unavailable.' })
  }
}
