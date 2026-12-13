import test from 'node:test'
import assert from 'node:assert/strict'
import { rehearsalFlows, rehearse } from '../mainnet-preview/rehearsal.mjs'

test('rehearsal exposes the named scopes and rejects everything else', async () => {
  assert.deepEqual(Object.keys(rehearsalFlows), ['payment','invoice','claim','giveaway','code'])
  await assert.rejects(rehearse('ETH','invoice'),/Unknown rehearsal/)
  await assert.rejects(rehearse('USDC','swap'),/Unknown rehearsal/)
  await assert.rejects(rehearse('HYPE','toString'),/Unknown rehearsal/)
})
