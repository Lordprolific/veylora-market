import { allowRequest, clientKey } from '../../server/zcash-rpc.js'
import { authenticatedUser, bearerToken, hasVerifiedElysiumWallet, sendJson, serviceClient, SupabaseConfigurationError, SupabaseRequestError } from '../../server/supabase.js'
import { noteOpening, PaymentEvidenceError, paymentClient, paymentCommitment, paymentReceipt, readCloakAddress, transactionHash } from '../../src/lib/private-hype.js'
import type { Hex } from 'viem'

type Request = { method?: string; body?: unknown; headers?: Record<string, string | string[] | undefined> }
type Response = { status: (code: number) => { json: (body: unknown) => unknown } }

export default async function handler(req: Request, res: Response) {
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Use POST.' })
  const token = bearerToken(req.headers)
  if (!token) return sendJson(res, 401, { ok: false, error: 'Connect and verify an Elysium wallet.' })
  if (!allowRequest(clientKey(req.headers), 30)) return sendJson(res, 429, { ok: false, error: 'Too many settlement requests. Retry shortly.' })
  const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {}
  const marketId = typeof body.marketId === 'string' ? body.marketId : ''
  const action = body.action
  const hash = typeof body.hash === 'string' ? body.hash.toLowerCase() : ''
  const opening = typeof body.opening === 'string' ? body.opening : ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(marketId) ||
      !['details', 'submit', 'verify', 'complete'].includes(String(action)) ||
      (action === 'submit' && !transactionHash.test(hash)) ||
      (action === 'verify' && !noteOpening.test(opening))) {
    return sendJson(res, 400, { ok: false, error: 'Invalid settlement request.' })
  }

  try {
    const db = serviceClient()
    const user = await authenticatedUser(db, token)
    if (!await hasVerifiedElysiumWallet(db, user.id)) {
      return sendJson(res, 403, { ok: false, error: 'A verified Elysium wallet is required.' })
    }
    const { data: market, error: marketError } = await db.from('markets')
      .select('owner_id,status,winner_bid_id,closes_at').eq('id', marketId).eq('currency', 'HYPE').maybeSingle()
    if (marketError) throw marketError
    if (!market?.winner_bid_id) return sendJson(res, 404, { ok: false, error: 'No awarded HYPE request was found.' })
    const { data: bid, error: bidError } = await db.from('bids')
      .select('bidder_id,amount::text,private_recipient').eq('market_id', marketId).eq('id', market.winner_bid_id).single()
    if (bidError) throw bidError
    const owner = market.owner_id === user.id
    const winner = bid.bidder_id === user.id
    if (!owner && !winner) return sendJson(res, 403, { ok: false, error: 'Settlement is available to the request owner and winning bidder.' })
    if ((action === 'verify' && !winner) || (['submit', 'complete'].includes(String(action)) && !owner)) {
      return sendJson(res, 403, { ok: false, error: 'This action belongs to the other settlement participant.' })
    }
    try { readCloakAddress(bid.private_recipient) }
    catch { return sendJson(res, 409, { ok: false, error: 'The winning bid needs a Cloak receiving address.' }) }

    const { data: settlement, error: settlementError } = await db.from('settlements')
      .select('txid').eq('market_id', marketId).eq('network', 'elysium-testnet').maybeSingle()
    if (settlementError) throw settlementError
    const details = { status: market.status, recipient: bid.private_recipient, amount: String(bid.amount),
      hash: settlement?.txid ?? null, role: owner ? 'owner' : 'winner', closesAt: market.closes_at,
      sendingEnabled: process.env.PRIVATE_HYPE_SEND_ENABLED === 'true' }
    if (action === 'details') return sendJson(res, 200, { ok: true, ...details })

    const settled = ['settlement_confirmed', 'completed'].includes(market.status)
    if (settled && action !== 'complete') return sendJson(res, 200, { ok: true, ...details })
    if (action === 'verify' && !settlement?.txid) {
      return sendJson(res, 409, { ok: false, error: 'The request owner must submit the payment first.' })
    }

    let commitment: string | null = null
    let confirmations: number | null = null
    const submittedHash = action === 'submit' ? hash : settlement?.txid ?? null
    if (action !== 'complete') {
      const receipt = await paymentReceipt(paymentClient(process.env.ELYSIUM_TESTNET_RPC_URL), submittedHash as Hex, market.closes_at)
      confirmations = receipt.confirmations
      if (action === 'verify') {
        const expected = await paymentCommitment(bid.private_recipient, String(bid.amount), opening as Hex)
        if (!receipt.outputs.some(log => log.args.commitment === expected)) {
          return sendJson(res, 409, { ok: false, error: 'The note does not match the winning recipient and HYPE amount.' })
        }
        commitment = expected.toString()
      }
    }

    const { data: status, error } = await db.rpc('record_elysium_settlement', {
      p_market_id: marketId, p_bid_id: market.winner_bid_id, p_user_id: user.id,
      p_action: action, p_txid: submittedHash, p_commitment: commitment, p_confirmations: confirmations,
    })
    if (error) {
      if (error.code === '23505') return sendJson(res, 409, { ok: false, error: 'This transaction has already settled another request.' })
      if (error.code === 'P0001') return sendJson(res, 409, { ok: false, error: 'Settlement changed. Refresh and try again.' })
      throw error
    }
    return sendJson(res, 200, { ok: true, ...details, status, hash: submittedHash })
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) return sendJson(res, 503, { ok: false, error: error.message })
    if (error instanceof SupabaseRequestError) return sendJson(res, 401, { ok: false, error: error.message })
    if (error instanceof PaymentEvidenceError) return sendJson(res, 409, { ok: false, error: error.message })
    return sendJson(res, 503, { ok: false, error: 'Could not check the settlement. Retry with the same transaction hash.' })
  }
}
