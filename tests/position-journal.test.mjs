import test from 'node:test'
import assert from 'node:assert/strict'
import {fingerprint,savePending,loadPending,confirmPosition} from '../src/lib/position-journal.ts'
import positionModule from './position-module.mjs'
const {sendReviewed,plan,blue}=positionModule

const owner='0x'+'11'.repeat(20), hash='0x'+'22'.repeat(32), other='0x'+'33'.repeat(20)
const step=plan('stake','1',{account:owner,hype:10n**19n},0n)
const key='pending'
function storage(){
  const data=new Map()
  return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}
}
const pending={digest:fingerprint(owner,step),after:'12'}
const tx={chainId:999,hash,from:owner,to:step.to,blockHash:hash,input:step.data,value:step.value}
const receipt={from:owner,transactionHash:hash,blockHash:hash,blockNumber:13n,status:'success'}
test('journal must be readable before a request reaches the wallet, timeout retains the action',async()=>{
  const store=storage()
  let sends=0
  const provider={request:async({method})=>{
    if(method==='eth_accounts')return [owner]
    if(method==='eth_chainId')return '0x3e7'
    sends++;assert.deepEqual(loadPending(store,key),pending);throw Error('timeout')
  }}
  const submit=s=>sendReviewed(provider,owner,step,step,Date.now()+5000,()=>savePending(s,key,pending))
  await assert.rejects(submit({...store,setItem(){}}),/recovery/)
  assert.equal(sends,0)
  await assert.rejects(submit(store),/timeout/)
  assert.equal(sends,1)
  assert.deepEqual(loadPending(store,key),pending)
})
test('a previous, unrelated or mismatched transaction cannot clear the pending record',()=>{
  const store=storage()
  savePending(store,key,pending)
  for(const changed of [{from:other},{to:blue},{input:'0x'},{value:0n},{chainId:1},{blockHash:null},{hash:'0x'}])
    assert.throws(()=>confirmPosition(store,key,owner,hash,{...tx,...changed},receipt))
  for(const changed of [{from:other},{transactionHash:'0x'},{blockNumber:12n}])
    assert.throws(()=>confirmPosition(store,key,owner,hash,tx,{...receipt,...changed}))
  assert.deepEqual(loadPending(store,key),pending)
  assert.equal(confirmPosition(store,key,owner,hash,tx,receipt),'success')
  assert.equal(loadPending(store,key),null)
})
test('reverts and legacy hash-only previews never count as a verified success',()=>{
  const store=storage()
  savePending(store,key,{...pending,hash})
  assert.equal(confirmPosition(store,key,owner,hash,tx,{...receipt,status:'reverted'}),'reverted')
  store.setItem(key,hash)
  assert.equal(confirmPosition(store,key,owner,hash,tx,receipt),'legacy')
})
test('repay all resets excessive allowances before requesting a share repayment',()=>{
  const p={account:owner,stable:50000000n,debt:10000000n,debtShares:123n}
  assert.equal(plan('repayAll','',p,2n**256n-1n).amount,0n)
  assert.equal(plan('repayAll','',p,0n).amount,10010000n)
  assert.equal(plan('repayAll','',p,10010000n).to,blue)
})
