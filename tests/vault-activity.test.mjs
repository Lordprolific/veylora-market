import test from 'node:test'
import assert from 'node:assert/strict'
import { addPaymentActivity, readPaymentActivity } from '../src/lib/vault-activity.ts'

const entry = (id, direction = 'received') => ({ id, direction, kind: 'invoice', amount: '0.05', at: 10 })

test('Vault activity is newest first, read markers persist, and receipt retries do not duplicate alerts', () => {
  const history = addPaymentActivity(addPaymentActivity(undefined, entry('one')), entry('two', 'sent'))
  const marked = readPaymentActivity(history, ['one'])
  assert.deepEqual(marked.map(({ id, read, direction }) => [id, read ?? false, direction]), [
    ['two', false, 'sent'], ['one', true, 'received'],
  ])
  assert.strictEqual(addPaymentActivity(marked, entry('one')), marked)
})
test('New activity does not become read when older entries are marked, and the private journal is bounded', () => {
  const history = Array.from({ length: 42 }, (_, i) => i).reduce((items, i) => addPaymentActivity(items, entry(String(i))), [])
  assert.equal(history.length, 40)
  assert.equal(history.at(-1).id, '2')
  const marked = readPaymentActivity(history, ['40'])
  assert.equal(marked[0].read, undefined)
  assert.equal(marked[1].read, true)
})
