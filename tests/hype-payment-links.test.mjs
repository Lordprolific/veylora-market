// Run with Node 24: node --test tests/hype-payment-links.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateReceiveKey, sealToReceiveTag, openSealedTicket } from '@gloamtrade/sdk'
import { sdkPaymentCode, sdkReceiveTag, veyloraPaymentCode, veyloraReceiveTag } from '../src/lib/hype-vault-tags.ts'
import { invoiceAmount, makeInvoice, parseVaultLink, validateInvoice, vaultLink } from '../src/lib/hype-payment-links.ts'

const pool = '0x1234567890abcdef1234567890abcdef12345678'
const otherPool = '0x2234567890abcdef1234567890abcdef12345678'
const origin = 'https://veylora.example'

test('invoice round trips with exact HYPE amount and receive tag', async () => {
  const receiver = await generateReceiveKey({postQuantum:true})
  const invoice = makeInvoice(pool, receiver.tag, ' 0.0004000 ')
  const url = new URL(vaultLink(origin, { kind: 'invoice', invoice }))
  assert.equal(url.pathname, '/invoice')
  assert.equal(url.search, '')
  assert.equal(invoice.amount, '0.0004')
  assert.match(invoice.recipient, /^veylorar2\./)
  assert.equal(sdkReceiveTag(invoice.recipient), receiver.tag)
  assert.deepEqual(parseVaultLink(url.hash, pool), { kind: 'invoice', invoice })
  assert.throws(() => parseVaultLink(url.hash, otherPool))
  assert.throws(() => validateInvoice(invoice, pool, invoice.expires))
  assert.throws(() => validateInvoice({ ...invoice, amount: '0.000400' }, pool))
  assert.throws(() => validateInvoice({ ...invoice, expires: Date.now() + 9 * 86400000 }, pool))
})

test('rejects unsafe, zero and over-cap amounts without float rounding', () => {
  for (const input of ['-1','0','1e-3','0.100000000000000001','0.0000000000000000001','NaN']) {
    assert.throws(() => invoiceAmount(input), input)
  }
  assert.equal(invoiceAmount('0.000000000000000001'), '0.000000000000000001')
  assert.equal(invoiceAmount('00.10000'), '0.1')
})

test('claim links carry recipient-encrypted ciphertext only in the fragment', async () => {
  const receiver = await generateReceiveKey({postQuantum:true}), wrong = await generateReceiveKey({postQuantum:true})
  const encoded = await sealToReceiveTag('synthetic note', receiver.tag)
  const url = new URL(vaultLink(origin, { kind: 'claim', ticket: encoded }))
  assert.equal(url.origin, origin)
  assert.equal(url.search, '')
  assert.equal(url.pathname, '/vault')
  assert(!url.href.includes('synthetic note'))
  const claim = parseVaultLink(url.hash, pool)
  assert.equal(claim.kind, 'claim')
  assert.match(claim.ticket, /^veylorap1\./)
  assert.equal(await openSealedTicket(sdkPaymentCode(claim.ticket), receiver), 'synthetic note')
  await assert.rejects(() => openSealedTicket(sdkPaymentCode(claim.ticket), wrong))
  for (const hash of ['#vault/claim/', '#vault/claim/%XX', '#vault/claim/gloam2t.' + 'x'.repeat(6000), '#vault/unknown/whatever', '#vault/invoice/null']) {
    assert.throws(() => parseVaultLink(hash, pool))
  }
})

test('same-page vault entries are scrubbed before the dashboard receives them', async () => {
  const { captureVaultEntry, vaultEntryEvent, vaultEntryLink } = await import('../src/lib/hype-payment-links.ts')
  const receiver = await generateReceiveKey({postQuantum:true})
  const url = new URL(vaultLink(origin, { kind: 'invoice', invoice: makeInvoice(pool, receiver.tag, '0.0004') }))
  const fakeWindow = new EventTarget()
  fakeWindow.location = { pathname: '/dashboard', search: '', hash: url.hash }
  fakeWindow.history = {
    state: null,
    replaceState(_state, _title, next) {
      const clean = new URL(next, origin)
      fakeWindow.location.pathname = clean.pathname
      fakeWindow.location.hash = clean.hash
    },
  }
  const received = []
  fakeWindow.addEventListener(vaultEntryEvent, e => received.push([fakeWindow.location.hash, e.detail, vaultEntryLink()]))
  globalThis.window = fakeWindow
  try {
    captureVaultEntry()
    assert.deepEqual(received, [['', undefined, url.hash]])
    assert.equal(fakeWindow.location.pathname, '/vault')
    captureVaultEntry()
    assert.equal(received.length, 1)
  } finally { delete globalThis.window }
})

test('legacy invoice and claim links work with the existing receive key', async () => {
  const key = await generateReceiveKey({postQuantum:true})
  const invoice = { ...makeInvoice(pool, key.tag, '0.01'), recipient: key.tag }
  const parsed = parseVaultLink('#vault/invoice/' + encodeURIComponent(JSON.stringify(invoice)), pool)
  assert.equal(parsed.invoice.recipient, veyloraReceiveTag(key.tag))
  const payload = 'existing encrypted note'
  const legacy = await sealToReceiveTag(payload, key.tag)
  const old = parseVaultLink('#vault/claim/' + encodeURIComponent(legacy), pool)
  assert.equal(old.ticket, legacy)
  const freshTag = veyloraReceiveTag(key.tag)
  const brandedTicket = veyloraPaymentCode(await sealToReceiveTag(payload, sdkReceiveTag(freshTag)))
  assert.equal(await openSealedTicket(sdkPaymentCode(brandedTicket), key), payload)
  assert.equal(await openSealedTicket(sdkPaymentCode(old.ticket), key), payload)
  assert.equal(sdkPaymentCode(freshTag), null)
  assert.equal(sdkReceiveTag(brandedTicket), null)
  assert.equal(sdkPaymentCode('veylorap1.' + 'x'.repeat(6000)), null)
})

test('only an invoice survives the tab reload and dismissal clears it', async () => {
  const { captureVaultEntry, clearVaultEntry } = await import('../src/lib/hype-payment-links.ts')
  const { vaultEntryLink: readAfterReload } = await import('../src/lib/hype-payment-links.ts?reload')
  const receiver = await generateReceiveKey({postQuantum:true})
  const invoice = new URL(vaultLink(origin, { kind: 'invoice', invoice: makeInvoice(pool, receiver.tag, '0.005') }))
  const fakeWindow = new EventTarget()
  const values = new Map()
  fakeWindow.sessionStorage = {
    getItem(key) { return values.get(key) ?? null },
    setItem(key, value) { values.set(key, value) },
    removeItem(key) { values.delete(key) },
  }
  fakeWindow.location = { pathname: invoice.pathname, search: '', hash: invoice.hash }
  fakeWindow.history = {
    state: null,
    replaceState(_state, _title, next) {
      const clean = new URL(next, origin)
      fakeWindow.location.pathname = clean.pathname
      fakeWindow.location.hash = clean.hash
    },
  }
  globalThis.window = fakeWindow
  try {
    captureVaultEntry()
    assert.equal(fakeWindow.location.hash, '')
    assert.equal(fakeWindow.location.pathname, '/vault')
    assert.equal(readAfterReload(), invoice.hash)
    clearVaultEntry(invoice.hash)
    assert.equal(readAfterReload(), '')
    const ticket = await sealToReceiveTag('synthetic note', receiver.tag)
    fakeWindow.location.hash = new URL(vaultLink(origin, { kind: 'claim', ticket })).hash
    captureVaultEntry()
    assert.equal(readAfterReload(), '')
  } finally { delete globalThis.window }
})

test('USDC invoices preserve six decimals and never downgrade to HYPE', async () => {
  const { parseVaultPaymentAmount } = await import('../src/lib/vault-payment-assets.ts')
  assert.deepEqual(parseVaultPaymentAmount('00.123450', 'USDC'), { units: 123450n, canonical: '0.12345' })
  for (const [value, units] of [['1.000001', 1000001n], ['5', 5000000n], ['500', 500000000n]]) {
    assert.equal(parseVaultPaymentAmount(value, 'USDC').units, units)
  }
  assert.throws(() => parseVaultPaymentAmount('0.100000000000000001', 'HYPE'), /0\.1 HYPE/)
  for (const amount of ['0.0000001', '0', '500.000001', '-0.05', '1e-3']) {
    assert.throws(() => parseVaultPaymentAmount(amount, 'USDC'), amount)
  }
  const receiver = await generateReceiveKey({postQuantum:true})
  const invoice = makeInvoice(pool, receiver.tag, '0.000001', Date.now(), 'USDC')
  const url = new URL(vaultLink(origin, { kind: 'invoice', invoice }))
  assert.equal(url.pathname, '/usdc/invoice')
  assert.match(url.hash, /^#vault\/usdc-invoice\//)
  assert.throws(() => parseVaultLink(url.hash.replace('/usdc-invoice/', '/invoice/'), pool, ['HYPE', 'USDC']))
  assert.throws(() => parseVaultLink(url.hash, pool))
  assert.deepEqual(parseVaultLink(url.hash, pool, ['HYPE', 'USDC']), { kind: 'invoice', invoice })
  assert.throws(() => parseVaultLink(url.hash, otherPool, ['USDC']))
  assert.throws(() => validateInvoice({ ...invoice, asset: null }, pool, Date.now(), ['USDC']))
  assert.throws(() => validateInvoice({ ...invoice, asset: 'USDT' }, pool, Date.now(), ['USDC']))
  assert.equal(makeInvoice(pool, receiver.tag, '0.01').asset, undefined)
})
