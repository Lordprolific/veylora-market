import { giveawayMode } from './vault-giveaway.ts'
import { sdkPaymentCode, sdkReceiveTag, veyloraPaymentCode, veyloraReceiveTag } from './hype-vault-tags.ts'

export type VaultInvoice = {
  id: string
  pool: string
  amount: string
  recipient: string
  expires: number
}
export type VaultLink = { kind: 'invoice'; invoice: VaultInvoice } | { kind: 'claim' | 'giveaway'; ticket: string }

const maxLinkLength = 6300
const maxLifetimeMs = 7 * 24 * 60 * 60 * 1000
export const vaultPath = '/vault'
export const isVaultPath = (path: string) => /^\/vault\/?$/.test(path)
const prefix = '#vault/'
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
function fail(): never { throw new Error('This is not a supported Veylora testnet vault link.') }

export function invoiceAmount(input: string): string {
  if (!/^\d{1,8}(?:\.\d{1,18})?$/.test(input)) fail()
  const [integer, fraction = ''] = input.split('.')
  const wei = BigInt(integer) * 10n ** 18n + BigInt(fraction.padEnd(18, '0'))
  if (wei < 1n || wei > 10n ** 17n) throw new Error('Enter a test amount above zero, up to 0.1 HYPE.')
  const decimals = fraction.replace(/0+$/, '')
  return String(BigInt(integer)) + (decimals ? '.' + decimals : '')
}
export function makeInvoice(pool: string, recipient: string, amount: string, now = Date.now()): VaultInvoice {
  if (!/^0x[\da-f]{40}$/i.test(pool) || !sdkReceiveTag(recipient)) fail()
  return { pool: pool.toLowerCase(), recipient: veyloraReceiveTag(recipient), amount: invoiceAmount(amount.trim()), id: crypto.randomUUID(), expires: now + maxLifetimeMs }
}
export function validateInvoice(invoice: VaultInvoice, pool: string, now = Date.now()) {
  if (!invoice || !idPattern.test(invoice.id) || !/^0x[\da-f]{40}$/i.test(invoice.pool) ||
      invoice.pool.toLowerCase() !== pool.toLowerCase() || !sdkReceiveTag(invoice.recipient) ||
      typeof invoice.amount !== 'string' || invoiceAmount(invoice.amount) !== invoice.amount ||
      !Number.isSafeInteger(invoice.expires) || invoice.expires > now + maxLifetimeMs) fail()
  if (invoice.expires <= now) throw new Error('This payment request has expired. Ask the recipient for a new link.')
}
export function vaultLink(origin: string, link: VaultLink): string {
  const payload = link.kind === 'invoice' ? JSON.stringify({ ...link.invoice, recipient: veyloraReceiveTag(link.invoice.recipient) }) : link.kind === 'giveaway' ? (giveawayMode(link.ticket) ? link.ticket : fail()) : veyloraPaymentCode(link.ticket)
  const hash = prefix + link.kind + '/' + encodeURIComponent(payload)
  if (hash.length > maxLinkLength) fail()
  return new URL(vaultPath + hash, origin).href
}
export function parseVaultLink(hash: string, pool: string): VaultLink {
  if (!hash.startsWith(prefix) || hash.length > maxLinkLength) fail()
  const path = hash.slice(prefix.length)
  const divider = path.indexOf('/')
  const kind = path.slice(0, divider)
  let value: string
  try { value = decodeURIComponent(path.slice(divider + 1)) } catch { return fail() }
  if (kind === 'claim' && sdkPaymentCode(value)) return { kind, ticket: value }
  if (kind === 'giveaway' && giveawayMode(value)) return { kind, ticket: value }
  if (kind !== 'invoice' || value.length > 520) fail()
  let invoice: VaultInvoice
  try { invoice = JSON.parse(value) as VaultInvoice } catch { return fail() }
  validateInvoice(invoice, pool)
  return { kind, invoice: { ...invoice, recipient: veyloraReceiveTag(invoice.recipient) } }
}
export const isVaultPaymentHash = (hash: string) => hash.startsWith(prefix)
export const vaultEntryEvent = 'veylora:vault-entry'
let entryLink = ''
const pendingInvoiceKey = 'veylora:pending-invoice:v1'
const invoicePrefix = prefix + 'invoice/'
export function captureVaultEntry() {
  if (typeof window === 'undefined') return
  const { pathname, hash } = window.location
  if ((!isVaultPath(pathname) && !/^\/dashboard\/?$/.test(pathname)) || !isVaultPaymentHash(hash)) return
  presentVaultEntry(window.location.hash)
}
export function presentVaultEntry(hash: string) {
  if (!isVaultPaymentHash(hash)) return
  entryLink = hash.length > maxLinkLength ? '#vault/invalid' : hash
  try {
    // The browser may ask for a reload to expose a wallet extension. Retain
    // only the invoice in this tab, never an encrypted claim or wallet secret.
    if (entryLink.startsWith(invoicePrefix)) window.sessionStorage.setItem(pendingInvoiceKey, entryLink)
    else window.sessionStorage.removeItem(pendingInvoiceKey)
  } catch { /* a blocked tab store does not prevent this visit from reviewing the link */ }
  window.history.replaceState(window.history.state, '', vaultPath + window.location.search)
  window.dispatchEvent(new Event(vaultEntryEvent))
  window.dispatchEvent(new Event('hashchange'))
}
export function vaultEntryLink() {
  if (entryLink || typeof window === 'undefined' || !(window.location.hash === '#vault' || (isVaultPath(window.location.pathname) && !window.location.hash))) return entryLink
  try {
    const pending = window.sessionStorage.getItem(pendingInvoiceKey) ?? ''
    return pending.startsWith(invoicePrefix) && pending.length <= maxLinkLength ? pending : ''
  } catch { return '' }
}
export function clearVaultEntry(expected: string) {
  if (!expected) return
  if (entryLink === expected) entryLink = ''
  try {
    if (window.sessionStorage.getItem(pendingInvoiceKey) === expected) window.sessionStorage.removeItem(pendingInvoiceKey)
  } catch { /* browser has no accessible tab store */ }
}
