import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { configuredOwner, ownerAccess } from '../server/owner-access.ts'
import { vaultPaymentAssets } from '../src/lib/vault-payment-assets.ts'
// Vercel emits .js; Node's source-only test runner needs the sole relative
// emitted import mapped to its TypeScript source.
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '../src/lib/vault-payment-assets.js' &&
        context.parentURL === new URL('../server/owner-metrics.ts', import.meta.url).href) {
      return nextResolve('../src/lib/vault-payment-assets.ts', context)
    }
    return nextResolve(specifier, context)
  },
})
const { sumPublicAmounts } = await import('../server/owner-metrics.ts')
hook.deregister()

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

test('pool event totals separate assets and preserve exact base units', () => {
  const { HYPE, USDC, VEYLORA } = vaultPaymentAssets
  const result = sumPublicAmounts([
    { args: { asset: HYPE.address, amount: 1n, from: 'NotReturned', commitment: 'NotReturned' } },
    { args: { asset: HYPE.address, amount: 1_000_000_000_000_000n }, transactionHash: 'NotReturned' },
    { args: { asset: ('0x' + USDC.address.slice(2).toUpperCase()), amount: 2_000_001n } },
    { args: { asset: VEYLORA.address, amount: 9_007_199_254_740_993_000_000_001n } },
  ])
  assert.deepEqual(result, {
    HYPE: { count: 2, amount: '0.001000000000000001' },
    USDC: { count: 1, amount: '2.000001' },
    VEYLORA: { count: 1, amount: '9007199.254740993000000001' },
  })
})

test('no Vault events means zero; unknown or invalid logs never become a reported zero', () => {
  const zero = { count: 0, amount: '0' }
  assert.deepEqual(sumPublicAmounts([]), { HYPE: zero, USDC: zero, VEYLORA: zero })
  assert.throws(() => sumPublicAmounts([{ args: {} }]))
  assert.throws(() => sumPublicAmounts([{ args: { asset: vaultPaymentAssets.HYPE.address, amount: -1n } }]))
  assert.throws(() => sumPublicAmounts([{ args: { asset: vaultPaymentAssets.USDC.address, amount: 1n }, removed: true }]))
  assert.throws(() => sumPublicAmounts([{ args: { asset: '0x0000000000000000000000000000000000000001', amount: 1n } }]))
})
