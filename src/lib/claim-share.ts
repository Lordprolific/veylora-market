import { isUsdcVaultPage, testnetVaultApi } from './testnet-vault-route.ts'
import { giveawayMode } from './vault-giveaway.ts'
import { sdkPaymentCode, veyloraPaymentCode } from './hype-vault-tags.ts'

export type ClaimShareKind = 'claim' | 'giveaway'
export const claimSharePaths = { claim: (isUsdcVaultPage() ? '/usdc' : '') + '/claim', giveaway: (isUsdcVaultPage() ? '/usdc' : '') + '/giveaway' } as const
export const claimShareId = /^[0-9a-f]{64}$/
export const claimShareBox = /^[A-Za-z0-9_-]{64,8100}$/
const keyPattern = /^[A-Za-z0-9_-]{43}$/
const utf8 = new TextEncoder()
const url64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const from64 = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
const scope = (kind: ClaimShareKind, purpose: 'id' | 'box') => utf8.encode('Veylora Elysium Testnet 99801 share v1:' + purpose + ':' + kind + ':')
function validated(kind: ClaimShareKind, ticket: string) {
  if (kind === 'giveaway' ? !giveawayMode(ticket) : !sdkPaymentCode(ticket)) throw new Error('Invalid claim link.')
  return kind === 'claim' ? veyloraPaymentCode(ticket) : ticket
}
async function locator(kind: ClaimShareKind, key: Uint8Array) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array([...scope(kind, 'id'), ...key]))))
}

export async function sealClaimShare(kind: ClaimShareKind, ticket: string) {
  const key = crypto.getRandomValues(new Uint8Array(32))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt'])
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: scope(kind, 'box') }, aes, utf8.encode(validated(kind, ticket))))
  return { fragment: url64(key), id: await locator(kind, key), box: url64(new Uint8Array([...iv, ...encrypted])) }
}
export function readClaimShareKey(fragment: string) {
  if (!keyPattern.test(fragment)) throw new Error('This claim link is incomplete. Ask the sender for the full link.')
  const key = from64(fragment)
  if (key.byteLength !== 32 || url64(key) !== fragment) throw new Error('This claim link is incomplete. Ask the sender for the full link.')
  return key
}
export async function openClaimShare(kind: ClaimShareKind, key: Uint8Array<ArrayBuffer>, box: string) {
  if (!claimShareBox.test(box)) throw new Error('Invalid claim link.')
  const bytes = from64(box)
  if (url64(bytes) !== box) throw new Error('Invalid claim link.')
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt'])
  const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0,12), additionalData: scope(kind,'box') }, aes, bytes.slice(12))
  return validated(kind,new TextDecoder('utf-8',{fatal:true}).decode(clear))
}

const fetchOptions = { credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer' } as const
export async function createClaimShare(origin: string, kind: ClaimShareKind, ticket: string) {
  const { id, box, fragment } = await sealClaimShare(kind, ticket)
  const response = await fetch(testnetVaultApi('hype-claim-link'), { ...fetchOptions, method:'POST',
    headers:{'Content-Type':'application/json'}, body:JSON.stringify({id,box}), signal:AbortSignal.timeout(10_000) })
  if (!response.ok || (await response.json()).ok !== true) throw new Error('Short link unavailable.')
  return new URL(claimSharePaths[kind] + '#' + fragment, origin).href
}
export async function resolveClaimShare(kind: ClaimShareKind, fragment: string) {
  const key = readClaimShareKey(fragment)
  const id = await locator(kind, key)
  // The fragment key never appears in a network request or in the locator.
  const response = await fetch(testnetVaultApi('hype-claim-link'), { ...fetchOptions, method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id}), signal:AbortSignal.timeout(10_000) })
  if (response.status === 404) throw new Error('This claim link could not be found. Ask the sender to copy a new one.')
  if (!response.ok) throw new Error('Could not load the claim right now. Try again.')
  const {box} = await response.json()
  try { return await openClaimShare(kind,key,box) }
  catch { throw new Error('This claim link could not be opened. Ask the sender to copy a new one.') }
}
