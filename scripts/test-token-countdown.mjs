import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isTokenLaunchLive, isMainnetLaunchLive, launchMilestones } from '../src/lib/launch-countdown.ts'
const launch = launchMilestones[1].at
const token = {
  chainId: 99901,
  token: '0x' + '1'.repeat(40),
  transaction: '0x' + '2'.repeat(64),
  poolId: '0x' + '3'.repeat(64),
  decimals: 18,
  initialSupplyRaw: (10n ** 27n).toString(),
  totalSupplyRaw: (10n ** 27n - 3826n).toString(),
  burnedSupplyRaw: '3826',
  block: '1234',
  market: '',
}
test('open countdown crosses noon only with the complete verified record', () => {
  assert.equal(isTokenLaunchLive(launch - 1, token), false)
  assert.equal(isTokenLaunchLive(launch, null), false)
  assert.equal(isTokenLaunchLive(launch, token), true)
})
test('product and token go live independently', () => {
  assert.equal(isMainnetLaunchLive(launch, token), false)
  assert.equal(isTokenLaunchLive(launch, { mainnet:'live', chainId:99901 }), false)
  assert.equal(isMainnetLaunchLive(launch, { mainnet:'live', chainId:99901 }), true)
  assert.equal(isTokenLaunchLive(launch, token), true)
})
test('wrong network and wrong pool do not make the token badge live', () => {
  assert.equal(isTokenLaunchLive(launch, { ...token, chainId:99801 }), false)
  assert.equal(isTokenLaunchLive(launch, { ...token, poolId:'0x' }), false)
})
