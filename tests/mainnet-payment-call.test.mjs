import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keccak256, zeroAddress } from 'viem'
import { bindMainnetVault, mainnetPaymentCall, verifyMainnetPaymentTarget } from '../server/mainnet-payment-call.mjs'
const pool='0x'+'a'.repeat(40), recipient='0x'+'b'.repeat(40), fakeCode='0x6001'
const cfg={chainId:99901,proofSystem:'pq',pool,runtimeCodeHash:keccak256(fakeCode),asset:'HYPE',maxAmountWei:1000n}
const word = x => '0x'+x.repeat(64)
const commitment=word('1'), root=word('2'), nullifier=word('3'), proof='0x'+'44'.repeat(1200), amount=480n
const intent=(fn,args,valueWei=0n,chainId=99901)=>({chainId,intent:{shieldBound:'shield',transfer:'private_send',unshield:'unshield'}[fn],plan:{amountWei:amount},exec:{poolAddress:pool,fn,valueWei,args}})
test('native mainnet deposit and recipient-bound withdrawal encode only reviewed values',()=>{
  const deposit=mainnetPaymentCall(intent('shieldBound',[zeroAddress,amount,commitment,proof],amount),cfg,{fn:'shieldBound',amount,commitment})
  assert.equal(deposit.chainId,99901)
  assert.equal(deposit.to.toLowerCase(),pool)
  assert.equal(deposit.value,amount)
  const exit=mainnetPaymentCall(intent('unshield',[proof,root,nullifier,zeroAddress,recipient,amount]),cfg,{fn:'unshield',amount,recipient,nullifier})
  assert.equal(exit.value,0n)
  assert.ok(exit.data.includes(recipient.slice(2)))
})
test('wrong chain, unreviewed receiver, testnet proof, wrong asset and altered deposit value fail closed',()=>{
  const good=[proof,root,nullifier,zeroAddress,recipient,amount]
  const expected={fn:'unshield',amount,recipient,nullifier}
  assert.throws(()=>mainnetPaymentCall(intent('unshield',good,0n,99801),cfg,expected))
  assert.throws(()=>mainnetPaymentCall(intent('unshield',good),cfg,{...expected,recipient:pool}))
  assert.throws(()=>mainnetPaymentCall(intent('unshield',['0x'+'44'.repeat(256),...good.slice(1)]),cfg,expected))
  assert.throws(()=>mainnetPaymentCall(intent('unshield',[...good.slice(0,3),pool,...good.slice(4)]),cfg,expected))
  assert.throws(()=>mainnetPaymentCall(intent('shieldBound',[zeroAddress,amount,commitment,proof],amount+1n),cfg,{fn:'shieldBound',amount,commitment}))
  assert.throws(()=>bindMainnetVault({...cfg,chainId:99801}))
})
test('a private send can only use the intended notes',()=>{
  const expected={fn:'transfer',amount,nullifier,commitments:[commitment,word('4')]}
  assert.equal(mainnetPaymentCall(intent('transfer',[proof,root,nullifier,expected.commitments]),cfg,expected).value,0n)
  assert.throws(()=>mainnetPaymentCall(intent('transfer',[proof,root,nullifier,[word('5'),word('4')]]),cfg,expected))
})
test('a mainnet RPC must match the pinned runtime before it can be considered for payments',async()=>{
  const calls=[]
  const rpc=(method,params)=>{calls.push([method,params]);return Promise.resolve({eth_chainId:'0x1863d',eth_blockNumber:'0x123',eth_getCode:fakeCode}[method])}
  assert.equal((await verifyMainnetPaymentTarget(cfg,rpc)).block,'0x123')
  assert.deepEqual(calls.map(x=>x[0]),['eth_chainId','eth_blockNumber','eth_getCode'])
  await assert.rejects(verifyMainnetPaymentTarget(cfg,async (m,p)=>m==='eth_getCode'?'0x6002':rpc(m,p)),/bytecode mismatch/)
})
