import { keccak256, stringToHex, zeroAddress, type Hex } from 'viem'
import { parseVaultPaymentAmount } from './vault-payment-assets.ts'

export const maxRequestSize = 205_000
const format = 'veylora-hype-999-to-99901-v1'
export type RecipientRequest = { format:string; pool:Hex; amount:string; commitment:Hex; proof:Hex; expires:number }

// Rebuild the exact public envelope. Never serialise an SDK intent or note.
export function parseRequest(raw:string, pool:Hex, now=Date.now()): RecipientRequest {
  if (raw.length > maxRequestSize) throw Error('Request file too large.')
  const value = JSON.parse(raw)
  if (!value || Object.keys(value).length !== 6 || value.format !== format ||
      value.pool !== pool.toLowerCase() || typeof value.amount !== 'string' ||
      parseVaultPaymentAmount(value.amount,'HYPE').canonical !== value.amount ||
      typeof value.commitment !== 'string' || !/^0x[0-9a-f]{64}$/.test(value.commitment) ||
      BigInt(value.commitment) === 0n || typeof value.proof !== 'string' ||
      !/^0x[0-9a-f]+$/.test(value.proof) || value.proof.length < 32002 || value.proof.length % 2 ||
      !Number.isSafeInteger(value.expires) || value.expires <= now || value.expires > now+86400000)
    throw Error('Invalid or expired HYPE request. Ask for a new file.')
  const {amount,commitment,proof,expires} = value
  return {format,pool:value.pool,amount,commitment,proof,expires}
}

export function recipientCode(req: RecipientRequest) {
  return keccak256(stringToHex(JSON.stringify(req))).slice(2,26)
}

export function createRequest(pool:Hex, amount:string, commitment:Hex, proof:Hex, now=Date.now()) {
  return parseRequest(JSON.stringify({format,pool:pool.toLowerCase(),amount,commitment,proof,expires:now+86400000}),pool,now)
}

export function recipientArgs(raw:string, code:string, pool:Hex, units:bigint) {
  const req = parseRequest(raw,pool)
  if (recipientCode(req) !== code.trim().toLowerCase()) throw Error('Request code mismatch. Verify directly with your recipient.')
  if (parseVaultPaymentAmount(req.amount,'HYPE').units !== units) throw Error('The requested amount changed.')
  return [zeroAddress,units,req.commitment,req.proof] as const
}
