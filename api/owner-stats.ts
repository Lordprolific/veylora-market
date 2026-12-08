import { allowRequest } from '../server/rate-limit.js'
import { authenticatedUser, bearerToken, sendJson, serviceClient, SupabaseRequestError } from '../server/supabase.js'
import { configuredOwner, ownerAccess } from '../server/owner-access.js'
import { getOwnerMetrics } from '../server/owner-metrics.js'

type Request = { method?: string; headers?: Record<string, string | string[] | undefined> }
type Response = { status:(code:number)=>{json:(body:unknown)=>unknown}; setHeader?:(name:string,value:string)=>unknown }

export default async function handler(req: Request, res: Response) {
  res.setHeader?.('Cache-Control', 'private, no-store')
  res.setHeader?.('X-Robots-Tag', 'noindex, nofollow')
  res.setHeader?.('X-Content-Type-Options', 'nosniff')
  if (req.method !== 'GET') return sendJson(res, 405, { ok: false, code: 'method' })
  const owner = process.env.VEYLORA_OWNER_DASHBOARD_ENABLED === 'true' ? configuredOwner(process.env.VEYLORA_OWNER_USER_ID) : null
  if (!owner) return sendJson(res, 404, { ok: false, code: 'unavailable' })
  const token = bearerToken(req.headers)
  if (!token) return sendJson(res, 401, { ok: false, code: 'sign_in' })
  try {
    const db = serviceClient()
    const user = await authenticatedUser(db, token)
    if (ownerAccess(owner, user) === 'denied') return sendJson(res, 403, { ok: false, code: 'forbidden' })
    const { data, error } = await db.auth.getClaims(token)
    if (error || !data?.claims) return sendJson(res, 401, { ok: false, code: 'sign_in' })
    const decision = ownerAccess(owner, user, data.claims)
    if (decision === 'mfa') return sendJson(res, 403, { ok: false, code: 'mfa' })
    if (decision !== 'allowed') return sendJson(res, 403, { ok: false, code: 'forbidden' })
    if (!allowRequest('owner-stats', 8)) return sendJson(res, 429, { ok: false, code: 'busy' })
    return sendJson(res, 200, { ok: true, ...(await getOwnerMetrics(db)) })
  } catch (error) {
    if (error instanceof SupabaseRequestError) return sendJson(res, 401, { ok: false, code: 'sign_in' })
    return sendJson(res, 503, { ok: false, code: 'unavailable' })
  }
}
