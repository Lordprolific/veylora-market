import test from 'node:test'
import assert from 'node:assert/strict'
import { createPublicClient, http } from 'viem'
import { vaultRead } from '../src/lib/vault-read.ts'

function mockRead(errors) {
  let count = 0
  const client = createPublicClient({ transport: http('https://example.invalid', {
    retryCount: 0,
    fetchFn: async () => {
      const error = errors[count++]
      return Response.json({ jsonrpc: '2.0', id: count, ...(error ? { error } : {result:'0x123'}) })
    },
  }) })
  return { read: () => client.getBlockNumber({cacheTime:0}), calls: () => count }
}
test('Vault recovers from a temporary RPC failure on a read',async()=>{
  const m=mockRead([{code:-32099,message:'temporarily unavailable'}])
  assert.equal(await vaultRead('network',m.read),291n)
  assert.equal(m.calls(),2)
})
test('persistent throttling stops and identifies the failing read without revealing RPC details',async()=>{
  const m=mockRead(Array(2).fill({code:-32005,message:'rate limit sensitive payload'}))
  await assert.rejects(vaultRead('balance',m.read),e=>/balance check failed.*busy/.test(e.message)&&!e.message.includes('sensitive'))
  assert.equal(m.calls(),2)
})
test('unknown RPC errors are labelled without replay',async()=>{
  const m=mockRead([{code:-32099,message:'unexpected'}])
  await assert.rejects(vaultRead('fee',m.read),/Vault fee check failed/)
  assert.equal(m.calls(),1)
})
test('never retry contract verification, user rejection or storage errors',async()=>{
  for(const err of [new Error('contract mismatch'),Object.assign(new Error('rejected'),{code:4001}),new Error('storage unavailable')]){
    let calls=0
    await assert.rejects(vaultRead('network',async()=>{calls++;throw err}),e=>e===err)
    assert.equal(calls,1)
  }
})
