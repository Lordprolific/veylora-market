export type ClaimLockMode = 'text' | 'digits'
type ClaimLock = { mode: ClaimLockMode; code: string }
const openPrefix = 'veylorag1.'
const lockedPrefix = 'veylorag2.'
const aad = new TextEncoder().encode('Veylora Elysium testnet giveaway v2')
const payload = /^[A-Za-z0-9_-]{32,1700}$/

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unbase64 = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
export function giveawayMode(ticket: unknown): 'open' | ClaimLockMode | null {
  if (typeof ticket !== 'string') return null
  if (ticket.startsWith(openPrefix) && payload.test(ticket.slice(openPrefix.length))) return 'open'
  const match = /^veylorag2\.([dn])\.([A-Za-z0-9_-]{70,2450})$/.exec(ticket)
  return match?.[1] === 'd' ? 'digits' : match?.[1] === 'n' ? 'text' : null
}
function normalizedCode(mode: ClaimLockMode, code: string) {
  const result = code.normalize('NFKC').trim().toLowerCase()
  if (mode === 'digits' ? !/^[0-9]{4,32}$/.test(result) : !/^[a-z0-9][a-z0-9 -]{3,63}$/.test(result)) {
    throw new Error(mode === 'digits' ? 'Enter 4 to 32 digits.' : 'Enter 4 to 64 letters or numbers. Spaces and hyphens are allowed.')
  }
  return result
}
export function validateClaimLock(lock: ClaimLock) { normalizedCode(lock.mode, lock.code) }
async function deriveKey(mode: ClaimLockMode, code: string, salt: Uint8Array<ArrayBuffer>, usage: KeyUsage) {
  const bytes = new TextEncoder().encode(mode + ':' + normalizedCode(mode, code))
  const key = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000, salt }, key,
    { name: 'AES-GCM', length: 256 }, false, [usage])
}
export async function createGiveawayTicket(sdkNote: string, lock?: ClaimLock) {
  if (!/^gloam1\.[A-Za-z0-9_-]{32,1700}$/.test(sdkNote)) throw new Error('Invalid giveaway payment.')
  if (!lock) return openPrefix + sdkNote.slice('gloam1.'.length)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(lock.mode, lock.code, salt, 'encrypt')
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, new TextEncoder().encode(sdkNote)))
  const bytes = new Uint8Array(salt.length + iv.length + encrypted.length)
  bytes.set(salt); bytes.set(iv, 16); bytes.set(encrypted, 28)
  return lockedPrefix + (lock.mode === 'digits' ? 'd.' : 'n.') + base64(bytes)
}
export async function readGiveawayTicket(ticket: string, code = '') {
  const mode = giveawayMode(ticket)
  if (!mode) throw new Error('This is not a Veylora giveaway.')
  if (mode === 'open') return 'gloam1.' + ticket.slice(openPrefix.length)
  const raw = ticket.slice(lockedPrefix.length + 2)
  const bytes = unbase64(raw)
  if (base64(bytes) !== raw) throw new Error('Invalid giveaway code.')
  const key = await deriveKey(mode, code, bytes.slice(0, 16), 'decrypt')
  try {
    const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(16, 28), additionalData: aad }, key, bytes.slice(28))
    const note = new TextDecoder('utf-8', { fatal: true }).decode(clear)
    if (!/^gloam1\.[A-Za-z0-9_-]{32,1700}$/.test(note)) throw new Error('Invalid note.')
    return note
  } catch {
    throw new Error('That answer did not unlock the giveaway.')
  }
}
