import assert from 'node:assert/strict'
import test from 'node:test'
import { blindRelayPass, passModulusBits, passSigningAlgorithm, passSuite, signBlindedRelayPass, verifyRelayPass } from '../src/lib/hype-relay-pass.ts'

test('blind passes verify, have distinct spend IDs, and fail with altered bytes or the wrong pool', async () => {
  const { publicKey, privateKey } = await passSuite.generateKey({
    publicExponent: Uint8Array.of(1, 0, 1), modulusLength: passModulusBits,
  })
  const pool = '0x' + '22'.repeat(20)
  const imported = await crypto.subtle.importKey('jwk', await crypto.subtle.exportKey('jwk', publicKey), passSigningAlgorithm, true, ['verify'])
  const first = await blindRelayPass(imported, pool)
  const second = await blindRelayPass(publicKey, pool)
  const a = await first.finalize(await signBlindedRelayPass(privateKey, first.blinded))
  const bSig = await signBlindedRelayPass(privateKey, second.blinded)
  const b = await second.finalize(bSig)
  assert.notEqual(first.blinded, a.message)
  const spendA = await verifyRelayPass(publicKey, pool, a)
  assert.match(spendA, /^[0-9a-f]{64}$/)
  assert.equal(await verifyRelayPass(publicKey, pool, a), spendA)
  assert.notEqual(await verifyRelayPass(publicKey, pool, b), spendA)
  await assert.rejects(() => first.finalize(bSig))
  await assert.rejects(() => verifyRelayPass(publicKey, '0x' + '33'.repeat(20), a))
  const tampered = a.message.slice(0, -2) + (a.message.endsWith('00') ? '01' : '00')
  await assert.rejects(() => verifyRelayPass(publicKey, pool, { ...a, message: tampered }))
  await assert.rejects(() => signBlindedRelayPass(privateKey, first.blinded + 'ff'))
})
