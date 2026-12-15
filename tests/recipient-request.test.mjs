import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseEther,zeroAddress} from 'viem'
import {createRequest,parseRequest,recipientCode,recipientArgs} from '../src/lib/recipient-request.ts'
const pool='0x'+'12'.repeat(20), commitment='0x'+'34'.repeat(32), proof='0x'+'ab'.repeat(60992)
const req=createRequest(pool,'0.01',commitment,proof)
const raw=JSON.stringify(req), code=recipientCode(req), amount=parseEther('0.01')
test('fixed asset, commitment and amount are pinned to the exact request',()=>{
  assert.deepEqual(recipientArgs(raw,code,pool,amount),[zeroAddress,amount,commitment,proof])
  assert.throws(()=>recipientArgs(raw,code,pool,amount+1n))
  assert.throws(()=>recipientArgs(raw,'0'.repeat(24),pool,amount))
  for(const patch of [{commitment:'0x'+'67'.repeat(32)},{proof:proof+'00'},{expires:req.expires-1}]){
    assert.throws(()=>recipientArgs(JSON.stringify({...req,...patch}),code,pool,amount))
  }
})
test('reject secret fields, invalid chain, wrong pool, unbounded files, malformed amounts and stale requests',()=>{
  assert.throws(()=>parseRequest(raw,pool,req.expires))
  assert.throws(()=>parseRequest(raw+' '.repeat(205001),pool))
  for(const patch of [{secret:'no'},{format:'mainnet'},{pool:zeroAddress},{amount:'0.2'},{amount:'0.010'},{amount:'0'},{proof:'0x12'},{commitment:'0x'+'00'.repeat(32)}]){
    assert.throws(()=>parseRequest(JSON.stringify({...req,...patch}),pool))
  }
})
