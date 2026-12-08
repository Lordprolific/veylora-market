import { allowRequest } from '../server/rate-limit.js'
import { getOwnerMetrics } from '../server/owner-metrics.js'
import { authenticatedUser, bearerToken, sendJson, serviceClient, SupabaseRequestError } from '../server/supabase.js'
import { configuredOwner, ownerAccess } from '../server/owner-access.js'

type Request = { method?: string; headers?: Record<string, string | string[] | undefined> }
type Response = { status:(code:number)=>{json:(body:unknown)=>unknown}; setHeader?:(name:string,value:string)=>unknown }

export default async function handler(req: Request, res: Response) {
  res.setHeader?.('Cache-Control', 'private, no-store')
  res.setHeader?.('X-Robots-Tag', 'noindex, nofollow')
  res.setHeader?.('X-Content-Type-Options', 'nosniff')
  if (req.method !== 'GET') return sendJson(res, 405, { ok: false, code: 'method' })
  const metricsEnabled = process.env.VEYLORA_OWNER_DASHBOARD_ENABLED === 'true'
  const setupOnly = !metricsEnabled && process.env.VEYLORA_OWNER_SETUP_ONLY === 'true'
  const owner = metricsEnabled || setupOnly ? configuredOwner(process.env.VEYLORA_OWNER_USER_ID) : null
  const pinnedFactor = configuredOwner(process.env.VEYLORA_OWNER_FACTOR_ID)
  if (!owner || (metricsEnabled && !pinnedFactor)) return sendJson(res, 404, { ok: false, code: 'unavailable' })
  const token = bearerToken(req.headers)
  if (!token) return sendJson(res, 401, { ok: false, code: 'sign_in' })
  try {
    const db = serviceClient()
    const user = await authenticatedUser(db, token)
    if (ownerAccess(owner, user) === 'denied') return sendJson(res, 403, { ok: false, code: 'forbidden' })
    const { data, error } = await db.auth.getClaims(token)
    if (error || !data?.claims) return sendJson(res, 401, { ok: false, code: 'sign_in' })
    const decision = ownerAccess(owner, user, data.claims)
    if (decision === 'denied') return sendJson(res, 403, { ok: false, code: 'forbidden' })
    if (metricsEnabled) {
      const session = typeof data.claims.session_id === 'string' ? configuredOwner(data.claims.session_id) : null
      if (!session) return sendJson(res, 401, { ok: false, code: 'sign_in' })
      if (decision === 'mfa') return sendJson(res, 403, { ok: false, code: 'mfa', factorId: pinnedFactor })
      const gate = await db.rpc('verify_veylora_owner_factor', {
        expected_owner: owner, expected_factor: pinnedFactor, claimed_session: session,
      })
      if (gate.error) return sendJson(res, 503, { ok: false, code: 'unavailable' })
      if (gate.data !== true) return sendJson(res, 403, { ok: false, code: 'mfa', factorId: pinnedFactor })
      if (!allowRequest('owner-stats', 8)) return sendJson(res, 429, { ok: false, code: 'busy' })
      return sendJson(res, 200, { ok: true, ...(await getOwnerMetrics(db)) })
    }
    if (decision === 'allowed') return sendJson(res, 403, { ok: false, code: 'setup_verified' })
    const factors = await db.auth.admin.mfa.listFactors({ userId: user.id })
    if (factors.error) return sendJson(res, 503, { ok: false, code: 'unavailable' })
    const totp = factors.data.factors.filter(factor => factor.factor_type === 'totp')
    const pending = totp.some(factor => factor.status === 'verified') ? null
      : totp.filter(factor => factor.status === 'unverified')
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0]
    return sendJson(res, 403, { ok: false, code: 'setup', pendingFactorId: configuredOwner(pending?.id) })
  } catch (error) {
    if (error instanceof SupabaseRequestError) return sendJson(res, 401, { ok: false, code: 'sign_in' })
    return sendJson(res, 503, { ok: false, code: 'unavailable' })
  }
}
