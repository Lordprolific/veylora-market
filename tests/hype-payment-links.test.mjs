// Run with Node 24: node --test tests/hype-payment-links.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateReceiveKey, sealToReceiveTag, openSealedTicket } from '@gloamtrade/sdk'
import { invoiceAmount, makeInvoice, parseVaultLink, validateInvoice, vaultLink } from '../src/lib/hype-payment-links.ts'

const pool = '0x1234567890abcdef1234567890abcdef12345678'
const otherPool = '0x2234567890abcdef1234567890abcdef12345678'
const origin = 'https://veylora.example'

test('invoice round trips with exact HYPE amount and receive tag', async () => {
  const receiver = await generateReceiveKey()
  const invoice = makeInvoice(pool, receiver.tag, ' 0.0004000 ')
  const url = new URL(vaultLink(origin, { kind: 'invoice', invoice }))
  assert.equal(url.pathname, '/dashboard')
  assert.equal(url.search, '')
  assert.equal(invoice.amount, '0.0004')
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
  const receiver = await generateReceiveKey(), wrong = await generateReceiveKey()
  const encoded = await sealToReceiveTag('synthetic note', receiver.tag)
  const url = new URL(vaultLink(origin, { kind: 'claim', ticket: encoded }))
  assert.equal(url.origin, origin)
  assert.equal(url.search, '')
  assert.equal(url.pathname, '/dashboard')
  assert(!url.href.includes('synthetic note'))
  const claim = parseVaultLink(url.hash, pool)
  assert.equal(claim.kind, 'claim')
  assert.equal(await openSealedTicket(claim.ticket, receiver), 'synthetic note')
  await assert.rejects(() => openSealedTicket(claim.ticket, wrong))
  for (const hash of ['#vault/claim/', '#vault/claim/%XX', '#vault/claim/gloam2t.' + 'x'.repeat(6000), '#vault/unknown/whatever', '#vault/invoice/null']) {
    assert.throws(() => parseVaultLink(hash, pool))
  }
})

test('same-page vault entries are scrubbed before the dashboard receives them', async () => {
  const { captureVaultEntry, vaultEntryEvent, vaultEntryLink } = await import('../src/lib/hype-payment-links.ts')
  const receiver = await generateReceiveKey()
  const url = new URL(vaultLink(origin, { kind: 'invoice', invoice: makeInvoice(pool, receiver.tag, '0.0004') }))
  const fakeWindow = new EventTarget()
  fakeWindow.location = { pathname: url.pathname, search: '', hash: url.hash }
  fakeWindow.history = {
    state: null,
    replaceState(_state, _title, next) { fakeWindow.location.hash = new URL(next, origin).hash },
  }
  const received = []
  fakeWindow.addEventListener(vaultEntryEvent, e => received.push([fakeWindow.location.hash, e.detail, vaultEntryLink()]))
  globalThis.window = fakeWindow
  try {
    captureVaultEntry()
    assert.deepEqual(received, [['#vault', undefined, url.hash]])
    captureVaultEntry()
    assert.equal(received.length, 1)
  } finally { delete globalThis.window }
})
