import { RSABSSA } from '@cloudflare/blindrsa-ts'

const suite = RSABSSA.SHA384.PSS.Randomized()
const prefix = new TextEncoder().encode('VeyLora Vault relay pass v1|Elysium Testnet 99801|')
const randomizedPrefixLength = 32 // RFC 9474 PrepareRandomize
const nonceLength = 32

export const passSuite = suite
export const passSigningAlgorithm = { name: 'RSA-PSS', hash: 'SHA-384' } as const
export const passModulusBits = 3072

export function hexPass(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

export function readPassHex(value: unknown, bytes: number): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'string' || value.length !== bytes * 2 || !/^[a-f0-9]+$/.test(value)) {
    throw new Error('Invalid relay pass encoding.')
  }
  const out = new Uint8Array(bytes)
  for (let i = 0; i < bytes; i++) out[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16)
  return out
}

function context(pool: string) {
  if (!/^0x[a-f0-9]{40}$/.test(pool)) throw new Error('Invalid relay pass scope.')
  return new Uint8Array([...prefix, ...readPassHex(pool.slice(2), 20)])
}

function assertKey(key: CryptoKey, type: 'public' | 'private') {
  const a = key.algorithm as RsaHashedKeyAlgorithm
  if (key.type !== type || a.name !== 'RSA-PSS' || a.hash.name !== 'SHA-384' ||
      a.modulusLength !== passModulusBits || hexPass(a.publicExponent) !== '010001') {
    throw new Error('Invalid relay pass key.')
  }
}

export async function blindRelayPass(publicKey: CryptoKey, pool: string) {
  assertKey(publicKey, 'public')
  const prepared = suite.prepare(new Uint8Array([...context(pool), ...crypto.getRandomValues(new Uint8Array(nonceLength))]))
  const { blindedMsg, inv } = await suite.blind(publicKey, prepared)
  return {
    blinded: hexPass(blindedMsg),
    finalize: async (blindSignature: unknown) => ({
      message: hexPass(prepared),
      signature: hexPass(await suite.finalize(publicKey, prepared, readPassHex(blindSignature, passModulusBits / 8), inv)),
    }),
  }
}

export async function signBlindedRelayPass(privateKey: CryptoKey, blinded: unknown) {
  assertKey(privateKey, 'private')
  return hexPass(await suite.blindSign(privateKey, readPassHex(blinded, passModulusBits / 8)))
}

export async function verifyRelayPass(publicKey: CryptoKey, pool: string, pass: { message: unknown; signature: unknown }) {
  assertKey(publicKey, 'public')
  const expected = context(pool)
  const message = readPassHex(pass.message, randomizedPrefixLength + expected.length + nonceLength)
  if (!expected.every((value, index) => message[index + randomizedPrefixLength] === value)) throw new Error('Wrong relay pass scope.')
  const signature = readPassHex(pass.signature, passModulusBits / 8)
  if (!await suite.verify(publicKey, signature, message)) throw new Error('Invalid relay pass signature.')
  // Use the nonce, NOT the signature, as the spend ID. Different valid signatures
  // over the same nonce must never grant another spend.
  return hexPass(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array([...expected, ...message.slice(-nonceLength)]))))
}
