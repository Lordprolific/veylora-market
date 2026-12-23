import test from 'node:test'
import assert from 'node:assert/strict'
import { canonicalName, feeCents, terms, leaseStatus } from '../src/lib/username-pricing.ts'
import solc from 'solc'
import { readFileSync } from 'node:fs'

test('case-insensitive ASCII usernames, single optional @', () => {
  assert.equal(canonicalName(' @Chief1 '), 'chief1')
  for (const s of ['', '@@abc', 'a b', 'K', 'аbc', 'a'.repeat(33), 'a.b']) assert.equal(canonicalName(s), '')
  assert.throws(() => feeCents('chief', 18))
})
test('all registration and renewal terms in cents', () => {
  const prices = [[6250,10000,17500,25000],[3125,5000,8750,12500],[938,1500,2625,3750],[313,500,875,1250],[125,200,350,500]]
  prices.forEach((row, i) => assert.deepEqual(terms.map(([m]) => feeCents('chief'.slice(0,i+1),m)), row))
})
test('registry compiles with the pinned Solidity compiler', () => {
  const content = readFileSync(new URL('../contracts/VeyLoraNames.sol', import.meta.url),'utf8')
  const result = JSON.parse(solc.compile(JSON.stringify({language:'Solidity', sources:{Names:{content}},
    settings:{optimizer:{enabled:true}, outputSelection:{'*':{'*':['evm.bytecode.object']}}}})))
  assert.ok(result.contracts?.Names.VeyLoraNames.evm.bytecode.object, JSON.stringify(result.errors))
})
test('active names are exclusive until the exact expiry block timestamp', () => {
  assert.equal(leaseStatus('0xAb',101n,100n,null),'taken')
  assert.equal(leaseStatus('0xAb',101n,100n,'0xCD'),'taken')
  assert.equal(leaseStatus('0xAb',101n,100n,'0xab'),'owned')
  assert.equal(leaseStatus('0xAb',101n,101n,'0xCD'),'available')
  assert.equal(leaseStatus('0xAb',0n,100n,null),'available')
})
