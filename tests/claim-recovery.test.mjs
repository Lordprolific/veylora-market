import test from 'node:test'
import assert from 'node:assert/strict'
import { inspectClaim } from '../src/lib/claim-recovery.ts'

const journal = (overrides = {}) => ({
  operation: {kind:'receive',input:'0xa1',target:'0xb2',paymentKind:'giveaway',...overrides},
  notes:[{asset:'0xAb',commitment:'0xb2'}],
})
const at = (spent,seen) => async (fn,value,height) => {
  assert.ok(height === 9n || height === 10n)
  assert.equal(value,fn === 'isSpent' ? '0xa1':'0xb2')
  return fn === 'isSpent' ? spent : seen
}
for (const [spent,seen,status] of [[true,true,'received'],[true,false,'spent'],[false,false,'unsettled'],[false,true,'pending']]) {
  test('hashless recovery checks both chain states for '+status,async()=>{
    const j=journal(), original=structuredClone(j)
    assert.equal(await inspectClaim(j,'0xab',10n,at(spent,seen)),status)
    assert.deepEqual(j,original)
  })
}
test('late inclusion or a failed RPC cannot resolve a pending claim',async()=>{
  assert.equal(await inspectClaim(journal(),'0xab',10n,async (_fn,_key,h)=>h===10n),'pending')
  await assert.rejects(inspectClaim(journal(),'0xab',10n,async ()=>{throw Error('offline')}),/offline/)
})
test('never release automatic invoice collection on an uncertain submission',async()=>{
  assert.equal(await inspectClaim(journal({paymentKind:'invoice'}),'0xab',10n,at(false,false)),'pending')
})
test('no hashless recovery for known hashes, different assets, missing outputs or outgoing transactions',async()=>{
  const noRead=async()=>assert.fail('unrelated transaction')
  for(const op of [{hash:'0x01'},{kind:'pay'},{kind:'deposit'},{kind:'withdraw'},{target:'0xff'},{input:undefined}])
    assert.equal(await inspectClaim(journal(op),'0xab',10n,noRead),'pending')
  assert.equal(await inspectClaim(journal(),'0xff',10n,noRead),'pending')
})
