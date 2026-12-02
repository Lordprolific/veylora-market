import { timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

type Request = { method?: string; headers?: Record<string, string | string[] | undefined> }
type Response = { status: (code: number) => { json: (body: unknown) => unknown } }
const sendJson = (res: Response, code: number, body: unknown) => res.status(code).json(body)

const opportunities = [
  { title: 'Veylora Operating Desk: HYPE OTC buy-side discovery', quantity: '0.01–0.03 HYPE' },
  { title: 'Veylora Operating Desk: HYPE OTC sell-side discovery', quantity: '0.01–0.03 HYPE' },
  { title: 'Veylora Operating Desk: larger HYPE OTC buy-side discovery', quantity: '0.03–0.08 HYPE' },
  { title: 'Veylora Operating Desk: larger HYPE OTC sell-side discovery', quantity: '0.03–0.08 HYPE' },
]
const description = 'Operator-posted discovery request on Elysium Testnet. It demonstrates the HYPE request workflow; it is not a customer order or an escrow commitment. Live HYPE offers and settlement are not enabled. No real funds are involved.'

export default async function handler(req: Request, res: Response) {
  if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Use GET.' })
  const secret = (process.env.CRON_SECRET || '').trim().replace(/^Bearer\s+/i, '')
  const headerValue = req.headers?.['x-veylora-cron-secret'] ?? req.headers?.authorization
  const suppliedHeader = Array.isArray(headerValue) ? headerValue[0] : headerValue
  const supplied = (suppliedHeader || '').trim().replace(/^Bearer\s+/i, '')
  const expected = Buffer.from(secret)
  const received = Buffer.from(supplied)
  if (!expected.length || expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return sendJson(res, 401, { ok: false, error: 'Unauthorized.' })
  }
  const ownerId = process.env.VEYLORA_PUBLISHER_USER_ID
  if (!ownerId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ownerId)) {
    return sendJson(res, 503, { ok: false, error: 'Publisher identity is not configured.' })
  }
  try {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !key) throw new Error('Server-side market operations are not configured.')
    const now = new Date()
    const slotMs = 30 * 60 * 1000
    const slot = new Date(Math.floor(now.getTime() / slotMs) * slotMs)
    const slotNumber = Math.floor(slot.getTime() / slotMs)
    const item = opportunities[((slotNumber % opportunities.length) + opportunities.length) % opportunities.length]
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data, error } = await db.rpc('publish_elysium_market_slot', {
      p_slot_start: slot.toISOString(),
      p_owner_id: ownerId,
      p_title: item.title,
      p_description: description,
      p_quantity: item.quantity,
      p_closes_at: new Date(slot.getTime() + 2 * 60 * 60 * 1000).toISOString()
    })
    if (error || !data) throw new Error('Publishing function failed.')
    const market = await db.from('markets').select('currency').eq('id',data).maybeSingle()
    if (market.error || !market.data) throw new Error('Publication could not be verified.')
    if (market.data.currency !== 'HYPE') {
      // The old publisher can already have used this slot during a cutover.
      return sendJson(res, 202, { ok: true, published: false, slot: slot.toISOString(), note: 'Existing legacy slot was preserved.' })
    }
    return sendJson(res, 200, { ok: true, published: true, marketId: data, currency:'HYPE', slot: slot.toISOString() })
  } catch {
    return sendJson(res, 500, { ok: false, error: 'Market publishing failed.' })
  }
}
