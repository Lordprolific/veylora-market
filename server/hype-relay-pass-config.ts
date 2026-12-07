import { passSigningAlgorithm } from '../src/lib/hype-relay-pass.js'

// Explicit preview gate. Production cannot turn this experiment on by accident.
export const relayPassPreviewEnabled = () =>
  process.env.VERCEL_ENV === 'preview' && process.env.HYPE_RELAY_PASS_PREVIEW === 'true'

export function relayPassKey(pool: string, kind: 'private' | 'public') {
  const raw = kind === 'private' ? process.env.HYPE_RELAY_PASS_SIGNING_JWK : process.env.HYPE_RELAY_PASS_VERIFY_JWK
  if (!relayPassPreviewEnabled() || !raw || process.env.HYPE_VAULT_ADDRESS?.toLowerCase() !== pool.toLowerCase()) {
    throw new Error('Relay pass preview is unavailable.')
  }
  return crypto.subtle.importKey('jwk', JSON.parse(raw), passSigningAlgorithm, kind === 'private', [kind === 'private' ? 'sign' : 'verify'])
}
