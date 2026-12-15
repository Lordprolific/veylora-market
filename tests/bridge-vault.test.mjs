import {test} from 'node:test'
import assert from 'node:assert/strict'
import {verifyFunding,vaultFundingLimit} from '../src/lib/bridge-vault.ts'
import {parseEther} from 'viem'
const tx='0x'+'ab'.repeat(32), account='0x'+'11'.repeat(20), other='0x'+'22'.repeat(20)
const receipt={state:'wallet-confirmed',deposit:{recipient:account,sender:account,amount:parseEther('0.02')}}
const verify=(result,amount=1n)=>verifyFunding(tx,account,amount,[],async()=>result)
test('only confirmed self-bridges can advance to Vault',async()=>{
  await verify(receipt,parseEther('0.02'))
  for(const state of ['source-pending','destination-failed','destination-pending','source-failed','unsupported','unavailable','withdrawal-claimed'])
    await assert.rejects(verify({...receipt,state}),/receipts/)
  for(const key of ['sender','recipient'])
    await assert.rejects(verify({...receipt,deposit:{...receipt.deposit,[key]:other}}),/same account/)
})
test('enforce delivered amount and Vault limit at wei precision',async()=>{
  assert.equal(vaultFundingLimit(parseEther('5')),parseEther('0.1'))
  await assert.rejects(verify(receipt,0n))
  await assert.rejects(verify(receipt,parseEther('0.02')+1n),/0.02/)
  await assert.rejects(verify({...receipt,deposit:{...receipt.deposit,amount:parseEther('2')}},parseEther('0.1')+1n),/0.1/)
})
test('reject local duplicates and malformed IDs before accessing RPC',async()=>{
  const never=()=>assert.fail('unexpected lookup')
  await assert.rejects(verifyFunding(tx,account,1n,['0x'+'AB'.repeat(32)],never),/already funded/)
  await assert.rejects(verifyFunding('0x',account,1n,[],never),/Invalid/)
})
