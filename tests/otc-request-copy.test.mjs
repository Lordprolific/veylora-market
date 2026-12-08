import test from 'node:test'
import assert from 'node:assert/strict'
import { parseQuoteDraft, readQuoteTerms } from '../src/lib/otc-terms.ts'

test('generated OTC headings have no trailing full stop and notes retain their punctuation', () => {
  const form = new FormData()
  for (const [key, value] of Object.entries({
    category: 'otc', side: 'buy', size: '2.5', quoteAsset: 'USDC',
    deadline: new Date(Date.now() + 600_000).toISOString(), notes: 'First line.\n\nSecond line.',
  })) form.set(key, value)
  const row = parseQuoteDraft(form)
  assert.equal(row.title, 'Buy 2.5 HYPE for USDC')
  assert.equal(row.description, row.title + '\n\nFirst line.\n\nSecond line.')
  for (const separator of ['', '.']) {
    const heading = row.title + separator
    assert.equal(readQuoteTerms({ ...row, description: heading })?.notes, '')
    assert.equal(readQuoteTerms({ ...row, description: heading + '\n\n' + form.get('notes') })?.notes, form.get('notes'))
  }
})
test('a legacy description written as prose remains intact', () => {
  const title = 'Sell 2.5 HYPE for USDC'
  assert.equal(readQuoteTerms({ title, quantity: '2.5 HYPE', category: 'otc', description: 'Settlement by arrangement.' })?.notes, 'Settlement by arrangement.')
})
