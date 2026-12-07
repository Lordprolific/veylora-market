import { createDecipheriv, createPrivateKey, createPublicKey, diffieHellman, hkdfSync } from 'node:crypto'

const context = 'Veylora Elysium Testnet Relay / key envelope / v1'
const pkcs8Prefix = Buffer.from('302e020100300506032b656e04220420','hex')
const spkiPrefix = Buffer.from('302a300506032b656e032100','hex')

function seedKey() {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!secret || secret.length < 40) throw new Error('Missing relay bootstrap configuration.')
  const seed = Buffer.from(hkdfSync('sha256', secret, context, 'x25519 receiving key', 32))
  try { return createPrivateKey({key:Buffer.concat([pkcs8Prefix,seed]),format:'der',type:'pkcs8'}) }
  finally { seed.fill(0) }
}

export function relayBootstrapPublicKey() {
  return createPublicKey(seedKey()).export({format:'der',type:'spki'}).subarray(-32).toString('base64url')
}

export function openRelayEnvelope(input: string, binding: string): `0x${string}` {
  if (!/^v1\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{22}$/.test(input)) {
    throw new Error('Invalid relay key envelope.')
  }
  const [,publicKey,nonce,ciphertext,tag] = input.split('.')
  const expected = Buffer.from(publicKey!,'base64url')
  const ephemeral = createPublicKey({key:Buffer.concat([spkiPrefix,expected]),format:'der',type:'spki'})
  const shared = diffieHellman({privateKey:seedKey(),publicKey:ephemeral})
  const wrapper = Buffer.from(hkdfSync('sha256',shared,context,binding,32))
  shared.fill(0)
  try {
    const cipher = createDecipheriv('aes-256-gcm',wrapper,Buffer.from(nonce!,'base64url'))
    cipher.setAAD(Buffer.from(binding))
    cipher.setAuthTag(Buffer.from(tag!,'base64url'))
    const raw = Buffer.concat([cipher.update(Buffer.from(ciphertext!,'base64url')),cipher.final()])
    try { return `0x${raw.toString('hex')}` }
    finally { raw.fill(0) }
  } finally { wrapper.fill(0) }
}
