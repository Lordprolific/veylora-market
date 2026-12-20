import { assetPrefix } from './testnet-vault-route.ts'
import { isVaultPaymentAsset, parseVaultPaymentAmount, type VaultPaymentAsset } from './vault-payment-assets.ts'
import { giveawayMode } from './vault-giveaway.ts'
import { sdkPaymentCode, sdkReceiveTag, veyloraPaymentCode, veyloraReceiveTag } from './hype-vault-tags.ts'

export type VaultInvoice = {
  id: string
  pool: string
  amount: string
  recipient: string
  expires: number
  asset?: VaultPaymentAsset
}
export type VaultLink = { kind: 'invoice'; invoice: VaultInvoice } | { kind: 'claim' | 'giveaway'; ticket: string }

const maxLinkLength = 6300
const maxLifetimeMs = 7 * 24 * 60 * 60 * 1000
export const vaultPath = assetPrefix() + '/vault'
export const isVaultPath = (path: string) => /^\/(?:(?:usdc|veylora)\/)?(?:vault|invoice)\/?$/.test(path)
const prefix = '#vault/'
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
function fail(): never { throw new Error('This is not a supported Veylora mainnet vault link.') }

export function invoiceAmount(input: string, asset: VaultPaymentAsset = 'HYPE'): string {
  return parseVaultPaymentAmount(input, asset).canonical
}
export function makeInvoice(pool: string, recipient: string, amount: string, now = Date.now(), asset: VaultPaymentAsset = 'HYPE'): VaultInvoice {
  if (!/^0x[\da-f]{40}$/i.test(pool) || !sdkReceiveTag(recipient) || !isVaultPaymentAsset(asset)) fail()
  return { pool: pool.toLowerCase(), recipient: veyloraReceiveTag(recipient), amount: invoiceAmount(amount.trim(), asset),
    id: crypto.randomUUID(), expires: now + maxLifetimeMs, ...(asset === 'HYPE' ? {} : { asset }) }
}
export function validateInvoice(invoice: VaultInvoice, pool: string, now = Date.now(), allowedAssets: readonly VaultPaymentAsset[] = ['HYPE']) {
  if (!invoice) fail()
  const asset = invoice.asset === undefined ? 'HYPE' : invoice.asset
  if (!isVaultPaymentAsset(asset) || !allowedAssets.includes(asset) ||
      !idPattern.test(invoice.id) || !/^0x[\da-f]{40}$/i.test(invoice.pool) ||
      invoice.pool.toLowerCase() !== pool.toLowerCase() || !sdkReceiveTag(invoice.recipient) ||
      typeof invoice.amount !== 'string' || invoiceAmount(invoice.amount, asset) !== invoice.amount ||
      !Number.isSafeInteger(invoice.expires) || invoice.expires > now + maxLifetimeMs) fail()
  if (invoice.expires <= now) throw new Error('This payment request has expired. Ask the recipient for a new link.')
}
export function vaultLink(origin: string, link: VaultLink): string {
  const payload = link.kind === 'invoice' ? JSON.stringify({ ...link.invoice, recipient: veyloraReceiveTag(link.invoice.recipient) }) : link.kind === 'giveaway' ? (giveawayMode(link.ticket) ? link.ticket : fail()) : veyloraPaymentCode(link.ticket)
  // Old clients must reject token links rather than reading them as HYPE.
  const wireKind = link.kind === 'invoice' && link.invoice.asset && link.invoice.asset !== 'HYPE' ? link.invoice.asset.toLowerCase() + '-invoice' : link.kind
  const hash = prefix + wireKind + '/' + encodeURIComponent(payload)
  if (hash.length > maxLinkLength) fail()
  const path = link.kind === 'invoice' ? assetPrefix(link.invoice.asset ?? 'HYPE') + '/invoice' : vaultPath
  return new URL(path + hash, origin).href
}
export function parseVaultLink(hash: string, pool: string, allowedAssets: readonly VaultPaymentAsset[] = ['HYPE']): VaultLink {
  if (!hash.startsWith(prefix) || hash.length > maxLinkLength) fail()
  const path = hash.slice(prefix.length)
  const divider = path.indexOf('/')
  const kind = path.slice(0, divider)
  let value: string
  try { value = decodeURIComponent(path.slice(divider + 1)) } catch { return fail() }
  if (kind === 'claim' && sdkPaymentCode(value)) return { kind, ticket: value }
  if (kind === 'giveaway' && giveawayMode(value)) return { kind, ticket: value }
  if ((kind !== 'invoice' && kind !== 'usdc-invoice' && kind !== 'veylora-invoice') || value.length > 2400) fail()
  let invoice: VaultInvoice
  try { invoice = JSON.parse(value) as VaultInvoice } catch { return fail() }
  const expected = kind === 'invoice' ? 'HYPE' : kind === 'usdc-invoice' ? 'USDC' : 'VEYLORA'
  if ((invoice?.asset ?? 'HYPE') !== expected) fail()
  validateInvoice(invoice, pool, Date.now(), allowedAssets)
  return { kind: 'invoice', invoice: { ...invoice, recipient: veyloraReceiveTag(invoice.recipient) } }
}
export const isVaultPaymentHash = (hash: string) => hash.startsWith(prefix)
export const vaultEntryEvent = 'veylora:vault-entry'
let entryLink = ''
const pendingInvoiceKey = 'veylora:pending-invoice:v1' + assetPrefix().replace('/', ':')
const isInvoiceHash = (value: string) => /^#vault\/(?:(?:usdc|veylora)-)?invoice\//.test(value)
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
    if (isInvoiceHash(entryLink)) window.sessionStorage.setItem(pendingInvoiceKey, entryLink)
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
    return isInvoiceHash(pending) && pending.length <= maxLinkLength ? pending : ''
  } catch { return '' }
}
export function clearVaultEntry(expected: string) {
  if (!expected) return
  if (entryLink === expected) entryLink = ''
  try {
    if (window.sessionStorage.getItem(pendingInvoiceKey) === expected) window.sessionStorage.removeItem(pendingInvoiceKey)
  } catch { /* browser has no accessible tab store */ }
}
