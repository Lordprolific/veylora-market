import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { build } from 'esbuild'

const result = await build({ entryPoints: ['src/lib/launch-countdown.ts'], bundle: true, format: 'esm', write: false })
const { launchMilestones, formatLaunchCountdown, isMainnetLaunchLive } = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'))

test('the two UTC dates are distinct and match the published target times', () => {
  assert.deepEqual(launchMilestones.map(x => new Date(x.at).toISOString()), ['2026-12-14T10:00:00.000Z', '2026-12-14T12:00:00.000Z'])
  const [mainnet, token] = launchMilestones
  const next = now => launchMilestones.find(x => x.at > now)
  assert.equal(next(mainnet.at - 1), mainnet)
  assert.equal(next(mainnet.at), token)
  assert.equal(next(token.at), undefined)
})

test('countdown is stable at midnight and never shows a negative duration', () => {
  assert.equal(formatLaunchCountdown(86_400_000, 0), '1d 00:00:00')
  assert.equal(formatLaunchCountdown(3_661_000, 0), '01:01:01')
  assert.equal(formatLaunchCountdown(1, 0), '00:00:01')
  assert.equal(formatLaunchCountdown(1, 2), '00:00:00')
})

test('mainnet badge requires the scheduled time and an explicit release on Elysium mainnet', () => {
  const at = launchMilestones[0].at
  assert.equal(isMainnetLaunchLive(at - 1, { mainnet: 'live', chainId: 99901 }), false)
  assert.equal(isMainnetLaunchLive(at, { mainnet: 'pending', chainId: null }), false)
  assert.equal(isMainnetLaunchLive(at, { mainnet: 'live', chainId: 99801 }), false)
  assert.equal(isMainnetLaunchLive(at, null), false)
  assert.equal(isMainnetLaunchLive(at, { mainnet: 'live', chainId: 99901 }), true)
})
