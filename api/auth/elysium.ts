import { createHash, randomBytes } from 'node:crypto'
import { recoverMessageAddress, type Hex } from 'viem'
import { allowRequest, clientKey } from '../../server/rate-limit.js'
import { preview } from '../../server/preview-network.js'
import { authenticatedUser, bearerToken, sendJson, serviceClient, SupabaseConfigurationError, SupabaseRequestError } from '../../server/supabase.js'

type Request = { method?: string; body?: unknown; headers?: Record<string, string | string[] | undefined> }
type Response = { status: (code: number) => { json: (body: unknown) => unknown }; setHeader?: (name: string, value: string) => unknown }
const marker = 'Veylora Market Elysium Mainnet (99901) sign-in'
const addressFormat = /^0x[0-9a-f]{40}$/i

function header(headers: Request['headers'], name: string) {
  const value = headers?.[name]
  return Array.isArray(value) ? value[0] : value
}

function sameOrigin(headers: Request['headers']) {
  const rawOrigin = header(headers, 'origin')
  const host = header(headers, 'host')
  if (!rawOrigin || !host) return null
  try {
    const origin = new URL(rawOrigin)
    if (origin.origin !== rawOrigin || origin.host.toLowerCase() !== host.toLowerCase()) return null
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
    return origin.protocol === 'https:' || (local && origin.protocol === 'http:') ? origin.origin : null
  } catch { return null }
}

export default async function handler(req: Request, res: Response) {
  if (!preview()) return sendJson(res,404,{error:'Preview only.'})
  res.setHeader?.('Cache-Control', 'no-store')
  if (req.method !== 'GET' && req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Use GET or POST.' })
  if (!allowRequest('elysium:' + req.method + ':' + clientKey(req.headers), req.method === 'GET' ? 30 : 12)) {
    return sendJson(res, 429, { ok: false, error: 'Too many wallet attempts. Try again shortly.' })
  }
  const token = bearerToken(req.headers)
  if (!token) return sendJson(res, 401, { ok: false, error: 'A signed-in session is required.' })
  const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {}
  const action = body.action
  const origin = req.method === 'POST' ? sameOrigin(req.headers) : null
  const address = typeof body.address === 'string' ? body.address.toLowerCase() : ''
  if (req.method === 'POST' && !origin) return sendJson(res, 403, { ok: false, error: 'Wallet sign-in requires a same-origin HTTPS request.' })
  if (req.method === 'POST' && (!addressFormat.test(address) || !['challenge', 'verify'].some(item => item === action))) {
    return sendJson(res, 400, { ok: false, error: 'A valid Elysium wallet address and sign-in action are required.' })
  }

  try {
    const db = serviceClient()
    const user = await authenticatedUser(db, token)
    if (req.method === 'GET') {
      const linked = await db.from('mainnet_preview_wallets').select('identity_address,verified_at').eq('user_id', user.id).maybeSingle()
      if (linked.error) throw linked.error
      const identity = linked.data ? { ...linked.data, network: 'elysium-mainnet' } : null
      return sendJson(res, 200, { ok: true, verified: Boolean(identity), identity })
    }

    const binding = ['Origin: ' + origin, 'Account: ' + user.id, 'Wallet: ' + address]
    if (action === 'challenge') {
      const issued = new Date()
      const id = randomBytes(16).toString('hex')
      const nonce = randomBytes(32).toString('hex')
      const expiresAt = new Date(issued.getTime() + 5 * 60_000).toISOString()
      const message = [
        marker, 'Prove control of this wallet. This signature does not send HYPE or authorize a payment.',
        ...binding, 'Challenge: ' + id, 'Nonce: ' + nonce, 'Issued at: ' + issued.toISOString(), 'Expires at: ' + expiresAt,
      ].join('\n')
      await db.from('wallet_auth_challenges').delete().eq('user_id', user.id).lt('expires_at', issued.toISOString())
      const saved = await db.from('wallet_auth_challenges').insert({ id, user_id: user.id, message, nonce_hash: createHash('sha256').update(nonce).digest('hex'), expires_at: expiresAt })
      if (saved.error) throw saved.error
      return sendJson(res, 200, { ok: true, challengeId: id, message, expiresAt })
    }

    const challengeId = typeof body.challengeId === 'string' ? body.challengeId : ''
    const signature = typeof body.signature === 'string' ? body.signature : ''
    if (!/^[0-9a-f]{32}$/.test(challengeId) || !/^0x[0-9a-f]{130}$/i.test(signature)) {
      return sendJson(res, 400, { ok: false, error: 'A valid challenge and 65-byte wallet signature are required.' })
    }
    const loaded = await db.from('wallet_auth_challenges').select('id,message,expires_at').eq('id', challengeId).eq('user_id', user.id).maybeSingle()
    if (loaded.error) throw loaded.error
    const challenge = loaded.data
    const lines = (challenge?.message as string | undefined)?.split('\n') ?? []
    if (!challenge || Date.parse(challenge.expires_at) <= Date.now() || lines[0] !== marker ||
      binding.some((value, index) => lines[index + 2] !== value) || lines[5] !== 'Challenge: ' + challengeId) {
      return sendJson(res, 401, { ok: false, error: 'This Elysium sign-in challenge expired, was used, or no longer matches your wallet.' })
    }
    let signer = ''
    try { signer = (await recoverMessageAddress({ message: challenge.message, signature: signature as Hex })).toLowerCase() } catch {}
    if (signer !== address) return sendJson(res, 401, { ok: false, error: 'The Elysium signature did not match your wallet.' })

    const consumed = await db.from('wallet_auth_challenges').delete().eq('id', challengeId).eq('user_id', user.id)
      .gt('expires_at', new Date().toISOString()).select('id').maybeSingle()
    if (consumed.error) throw consumed.error
    if (!consumed.data) return sendJson(res, 401, { ok: false, error: 'This Elysium sign-in challenge has already been used.' })

    const verifiedAt = new Date().toISOString()
    const saved = await db.from('mainnet_preview_wallets').upsert({ user_id: user.id, identity_address: address, verified_at: verifiedAt }, { onConflict: 'user_id', ignoreDuplicates: true })
    if (saved.error?.code === '23505') return sendJson(res, 409, { ok: false, error: 'That Elysium wallet is already linked to another Veylora account.' })
    if (saved.error) throw saved.error
    const linked = await db.from('mainnet_preview_wallets').select('identity_address,verified_at').eq('user_id', user.id).maybeSingle()
    if (linked.error) throw linked.error
    if (linked.data?.identity_address !== address) return sendJson(res, 409, { ok: false, error: 'Select the Elysium wallet already linked to this Veylora account.' })
    return sendJson(res, 200, { ok: true, identityAddress: address, network: 'elysium-mainnet', verifiedAt: linked.data.verified_at })
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) return sendJson(res, 503, { ok: false, error: error.message })
    if (error instanceof SupabaseRequestError) return sendJson(res, 401, { ok: false, error: error.message })
    console.error('Elysium wallet authentication failed', { action: req.method === 'GET' ? 'status' : action })
    return sendJson(res, 503, { ok: false, error: 'Elysium wallet sign-in is not available right now.' })
  }
}
