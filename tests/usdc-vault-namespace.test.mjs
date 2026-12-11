import assert from 'node:assert/strict'
import test from 'node:test'
import { selectTestnetVaultEnv } from '../server/testnet-vault-request.ts'

const h = '0x' + 'a'.repeat(40)
const u = '0x' + 'b'.repeat(40)
const env = {
  VERCEL_ENV:'production',
  HYPE_VAULT_ADDRESS:h,
  HYPE_EXPECTED_RELAY:h,
  HYPE_RELAY_FUNCTION_ENABLED:'true',
  HYPE_RELAY_WRAPPING_SECRET:'keep-native',
  USDC_TESTNET_VAULT_ADDRESS:u,
  USDC_TESTNET_EXPECTED_RELAY:u,
  USDC_TESTNET_RELAY_WRAPPING_SECRET:'separate-test-only',
  USDC_TESTNET_RELAY_ENABLED:'true',
  USDC_TESTNET_RELAY_PASS_ENABLED:'true',
  USDC_VAULT_NAMESPACE_ENABLED:'true',
}

test('existing unversioned HYPE APIs retain all existing configuration', () => {
  assert.equal(selectTestnetVaultEnv(undefined, env), env)
  assert.equal(selectTestnetVaultEnv(undefined, env).HYPE_VAULT_ADDRESS, h)
})

test('explicit USDC namespace selects distinct test vault and relay settings', () => {
  const next = selectTestnetVaultEnv('usdc', env)
  assert.equal(next.TESTNET_VAULT_ASSET, 'USDC')
  assert.equal(next.HYPE_VAULT_ADDRESS, u)
  assert.equal(next.HYPE_EXPECTED_RELAY, u)
  assert.equal(next.HYPE_RELAY_WRAPPING_SECRET, 'separate-test-only')
  assert.equal(next.HYPE_RELAY_PASS_ENABLED, 'true')
  assert.equal(next.HYPE_RELAY_PASS_PREVIEW, 'true')
  assert.equal(env.HYPE_RELAY_WRAPPING_SECRET, 'keep-native')
})

test('unknown, duplicate, disabled and overlapping targets fail without falling back', () => {
  for (const token of ['bad', '', ['usdc', 'usdc']]) assert.equal(selectTestnetVaultEnv(token, env), null)
  assert.equal(selectTestnetVaultEnv('usdc', {...env, USDC_VAULT_NAMESPACE_ENABLED:'false'}), null)
  assert.equal(selectTestnetVaultEnv('usdc', {...env, USDC_TESTNET_VAULT_ADDRESS:h}), null)
  assert.equal(selectTestnetVaultEnv('usdc', {...env, VERCEL_ENV:'development'}), null)
  assert.equal(selectTestnetVaultEnv('usdc', {...env, USDC_TESTNET_RELAY_WRAPPING_SECRET:undefined}).HYPE_RELAY_WRAPPING_SECRET, undefined)
})
