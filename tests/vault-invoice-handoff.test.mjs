import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sendInvoiceHandoff, watchInvoiceHandoff } from '../src/lib/vault-invoice-handoff.ts'
const scope = () => crypto.randomUUID()
const hash = '#vault/invoice/qa-fixture'

test('one already-open same-session tab receives the review', async () => {
  const identity = scope()
  const received = []
  const a = watchInvoiceHandoff(identity, async value => () => received.push(value))
  const b = watchInvoiceHandoff(identity, async value => () => received.push(value))
  try {
    assert.equal(await sendInvoiceHandoff(identity, hash, new AbortController().signal), true)
    assert.deepEqual(received, [hash])
  } finally { a(); b() }
})
test('another session cannot receive a request; claim fragments are never sent', async () => {
  const identity = scope()
  const stop = watchInvoiceHandoff(identity, async () => () => assert.fail('wrong session or claim forwarded'))
  try {
    assert.equal(await sendInvoiceHandoff(scope(), hash, new AbortController().signal), false)
    assert.equal(await sendInvoiceHandoff(identity, '#vault/claim/example', new AbortController().signal), false)
  } finally { stop() }
})
test('a closed request stays closed', async () => {
  const c = new AbortController()
  c.abort()
  assert.equal(await sendInvoiceHandoff(scope(), hash, c.signal), false)
})
