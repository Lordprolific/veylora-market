import { passSigningAlgorithm } from '../src/lib/hype-relay-pass.js'

// Explicit environment gates keep the old flow available for a controlled rollback.
export const relayPassEnabled = () =>
  (process.env.VERCEL_ENV === 'preview' && process.env.HYPE_RELAY_PASS_PREVIEW === 'true') ||
  (process.env.VERCEL_ENV === 'production' && process.env.HYPE_RELAY_PASS_ENABLED === 'true')

export function relayPassKey(pool: string, kind: 'private' | 'public') {
  const raw = kind === 'private' ? process.env.HYPE_RELAY_PASS_SIGNING_JWK : process.env.HYPE_RELAY_PASS_VERIFY_JWK
  if (!relayPassEnabled() || !raw || process.env.HYPE_VAULT_ADDRESS?.toLowerCase() !== pool.toLowerCase()) {
    throw new Error('Relay passes are unavailable.')
  }
  return crypto.subtle.importKey('jwk', JSON.parse(raw), passSigningAlgorithm, kind === 'private', [kind === 'private' ? 'sign' : 'verify'])
}
