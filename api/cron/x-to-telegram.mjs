import { randomUUID, timingSafeEqual } from 'node:crypto'
import { loadRelayConfig, makeRelayServices, RelayError, relayTick } from '../../server/x-telegram-relay.mjs'

export const maxDuration = 120

export default async function handler(req, res) {
  res.setHeader('Cache-Control','no-store')
  if (req.method !== 'POST') return res.status(405).json({ok:false})
  const secret = process.env.VEYLORA_X_RELAY_SECRET || ''
  const supplied = req.headers.authorization
  const expected = Buffer.from('Bearer '+secret)
  if (secret.length<32 || typeof supplied!=='string' || Buffer.byteLength(supplied)!==expected.length ||
      !timingSafeEqual(Buffer.from(supplied),expected)) return res.status(401).json({ok:false})
  if(process.env.VEYLORA_X_RELAY_ENABLED!=='true') return res.status(200).json({ok:true,status:'disabled'})
  try {
    const cfg=loadRelayConfig(process.env)
    const result=await relayTick(makeRelayServices(cfg),randomUUID(),cfg.xId)
    return res.status(200).json({ok:true,...result})
  } catch (err) {
    const code=err instanceof RelayError ? err.message : 'relay_unavailable'
    // Never log request URLs, credentials, or raw transport errors.
    console.error('[x-to-telegram]',code)
    return res.status(503).json({ok:false,code})
  }
}
