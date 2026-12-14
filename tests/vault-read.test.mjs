import test from 'node:test'
import assert from 'node:assert/strict'
import { createPublicClient } from 'viem'
import { publicRpc } from '../src/lib/public-rpc.ts'
import { vaultRead } from '../src/lib/vault-read.ts'

function mockRead(errors) {
  let count = 0
  const client = createPublicClient({ transport: publicRpc('https://example.invalid', 5000, async () => {
      const error = errors[count++]
      return Response.json({ jsonrpc: '2.0', id: count, ...(error ? { error } : {result:'0x123'}) })
    }) })
  return { read: () => client.getBlockNumber({cacheTime:0}), calls: () => count }
}
test('Vault recovers from a temporary RPC failure on a read',async()=>{
  const m=mockRead([{code:-32099,message:'temporarily unavailable'}])
  assert.equal(await vaultRead('network',m.read),291n)
  assert.equal(m.calls(),2)
})
test('unclassified server failures get a bounded retry on public reads',async()=>{
  const m=mockRead([{code:-32099,message:'RPC Request failed.'}])
  assert.equal(await vaultRead('network',m.read),291n)
  assert.equal(m.calls(),2)
})
test('persistent throttling stops and identifies the failing read without revealing RPC details',async()=>{
  const m=mockRead(Array(3).fill({code:-32005,message:'rate limit sensitive payload'}))
  await assert.rejects(vaultRead('balance',m.read),e=>/balance check failed.*busy/.test(e.message)&&!e.message.includes('sensitive'))
  assert.equal(m.calls(),3)
})
test('invalid read parameters are labelled without replay',async()=>{
  const m=mockRead([{code:-32602,message:'invalid params'}])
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
test('no broadcast, wallet signature or wallet access on the shared read transport', async()=>{
  let count=0
  const {request}=publicRpc('https://example.invalid',5000,async()=>{count++;throw Error()})({})
  for(const method of ['eth_sendTransaction','eth_sendRawTransaction','eth_requestAccounts','personal_sign','eth_signTypedData_v4']){
    await assert.rejects(request({method}))
  }
  assert.equal(count,0)
})
test('giveaway pool history retries a temporary failure and retains exact block bounds',async()=>{
  const bodies=[]
  const {request}=publicRpc('https://example.invalid',5000,async(_,init)=>{
    const body=JSON.parse(init.body)
    bodies.push(body.params)
    return Response.json({jsonrpc:'2.0',id:body.id,...(bodies.length===1?{error:{code:-32099,message:'upstream unavailable'}}:{result:[]})})
  })({})
  const params=[{fromBlock:'0x123',toBlock:'0x456'}]
  assert.deepEqual(await request({method:'eth_getLogs',params}),[])
  assert.deepEqual(bodies,[params,params])
})
test('never retry a reverted simulation',async()=>{
  let count=0
  const {request}=publicRpc('https://example.invalid',5000,async()=>{
    count++
    return Response.json({jsonrpc:'2.0',id:1,error:{code:3,message:'execution reverted'}})
  })({})
  await assert.rejects(request({method:'eth_call',params:[]}))
  assert.equal(count,1)
})
