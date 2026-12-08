import assert from 'node:assert/strict'
import test from 'node:test'
import { configuredOwner, ownerAccess } from '../server/owner-access.ts'
import { sumPublicAmounts } from '../server/owner-metrics.ts'

const id = '462df851-6769-4e0b-9f21-059391513a60'
const other = '28da1a07-f7b7-42cc-88fb-e3c9bcdefd2b'
const now = 1_790_000_000_000
const owner = { id, email_confirmed_at: '2026-12-01' }
const claims = { sub: id, aal: 'aal2', exp: now / 1000 + 600 }

test('owner configuration has no default, wildcard, substring or multi-user shortcut', () => {
  for (const value of [undefined, 'admin', '*', id + ',' + other, ' ' + id]) assert.equal(configuredOwner(value), null)
  assert.equal(configuredOwner(id.toUpperCase()), id)
})

test('only the named, non-anonymous owner with a verified email and valid AAL2 can enter', () => {
  assert.equal(ownerAccess(id, owner, claims, now), 'allowed')
  assert.equal(ownerAccess(id, {...owner, id:other}, claims, now), 'denied')
  assert.equal(ownerAccess(id, {...owner, is_anonymous:true}, claims, now), 'denied')
  assert.equal(ownerAccess(id, {id}, claims, now), 'denied')
  assert.equal(ownerAccess(null, owner, claims, now), 'denied')
  assert.equal(ownerAccess(id, owner, {...claims, sub:other}, now), 'denied')
  assert.equal(ownerAccess(id, owner, {...claims, exp:now / 1000}, now), 'denied')
  assert.equal(ownerAccess(id, owner, {...claims, aal:'aal1'}, now), 'mfa')
  assert.equal(ownerAccess(id, owner, {...claims, aal:'admin'}, now), 'denied')
})

test('public chain totals use exact wei and discard event-level fields', () => {
  const r = sumPublicAmounts([
    {args:{amount:1n, from:'0xNotReturned', commitment:'NotReturned'}},
    {args:{amount:1_000_000_000_000_000n}, transactionHash:'NotReturned'},
  ])
  assert.deepEqual(r, {count:2, hype:'0.001000000000000001'})
  assert.deepEqual(sumPublicAmounts([]), {count:0, hype:'0'})
  assert.throws(() => sumPublicAmounts([{args:{}}]))
  assert.throws(() => sumPublicAmounts([{args:{amount:1n},removed:true}]))
})
