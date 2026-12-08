import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { encodeFunctionData } from 'viem'
import { createGiveawayWithWallet, giveawayTransferAbi, giveawayTransferArgs } from '../src/lib/vault-direct-giveaway.ts'

const hex = (bytes, v='1') => '0x' + v.repeat(bytes*2)
const pool = hex(20)
const receiptHash = hex(32,'a')
const intent = {intent:'private_send',chainId:99801,exec:{poolAddress:pool,fn:'transfer',valueWei:0n,args:[hex(256),hex(32,'2'),hex(32,'3'),[hex(32,'4'),hex(32,'5')]]}}

test('direct giveaway accepts only the configured Elysium Testnet transfer', () => {
  const args = giveawayTransferArgs(intent,pool)
  const calldata = encodeFunctionData({abi:giveawayTransferAbi,functionName:'transfer',args})
  assert.match(calldata,/^0x[0-9a-f]+$/)
  for (const wrong of [{chainId:99901},{intent:'withdraw'},{exec:undefined}]) {
    assert.throws(()=>giveawayTransferArgs({...intent,...wrong},pool))
  }
  for (const wrong of [{poolAddress:hex(20,'2')},{fn:'unshield'},{valueWei:1n},{args:[hex(4)]},{args:[hex(255),...intent.exec.args.slice(1)]},{args:[hex(256),hex(32),hex(32),[hex(32)]]}]) {
    assert.throws(()=>giveawayTransferArgs({...intent,exec:{...intent.exec,...wrong}},pool))
  }
})

function hooks(trace, overrides={}) {
  return {simulate:async()=>trace.push('simulate'),checkWallet:async()=>trace.push('wallet check'),
    persist:async()=>trace.push('save notes'),submit:async()=>{trace.push('ask wallet');return receiptHash},
    cancel:async()=>trace.push('clear pending'),confirm:async hash=>trace.push('verify '+hash),...overrides}
}
test('simulates and saves before the wallet prompt, and confirms before sharing',async()=>{
  const trace=[]
  await createGiveawayWithWallet(hooks(trace))
  assert.deepEqual(trace,['simulate','wallet check','save notes','ask wallet','verify '+receiptHash])
})
test('does not prompt or persist if simulation or current wallet validation fails',async()=>{
  const trace=[]
  await assert.rejects(createGiveawayWithWallet(hooks(trace,{simulate:async()=>{throw Error('unavailable')}})),/unavailable/)
  assert.deepEqual(trace,[])
  await assert.rejects(createGiveawayWithWallet(hooks(trace,{checkWallet:async()=>{throw Error('wrong network')}})),/wrong network/)
  assert.deepEqual(trace,['simulate'])
})
test('only explicit wallet cancellation clears pending; uncertain results never auto-retry',async()=>{
  for (const rejected of [true,false]){
    const trace=[]
    const submit=async()=>{trace.push('ask wallet');throw {cause:{code:rejected?4001:500}}}
    await assert.rejects(createGiveawayWithWallet(hooks(trace,{submit})),rejected?/cancelled/:/Do not retry/)
    assert.equal(trace.filter(x=>x==='ask wallet').length,1)
    assert.equal(trace.includes('clear pending'),rejected)
    assert.equal(trace.some(x=>x.startsWith('verify')),false)
  }
  const trace=[]
  await assert.rejects(createGiveawayWithWallet(hooks(trace,{submit:async()=>hex(4)})),/valid transaction hash/)
  assert.equal(trace.includes('clear pending'),false)
})
test('creation bypasses relay readiness, while the existing paid and claim paths keep it',async()=>{
  const s=await readFile('src/lib/hype-vault.ts','utf8')
  const actions=s.slice(s.indexOf("if (command.type === 'pay' || command.type === 'giveaway')"))
  assert.match(actions,/if \(command.type === 'giveaway'\)[\s\S]*?\} else \{\s*await relayReady\(\)/)
  assert.match(actions,/await createGiveawayWithWallet\([\s\S]*?return 'Giveaway confirmed\.[\s\S]*?relayWithJournal\(intent/)
  assert.match(actions,/if \(command.type === 'receive'\)[\s\S]*?await relayReady\(\)\s*if \(!await secureNote/)
})
