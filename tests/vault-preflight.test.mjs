import test from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'
import { buildShieldBoundIntent } from '@gloamtrade/sdk'
import { vaultJournal } from '../src/lib/hype-vault-storage.ts'
import { vaultPaymentAssets, depositCapacity } from '../src/lib/vault-payment-assets.ts'
import { reviewedDeposit, confirmPendingJournal } from '../src/lib/vault-preflight.ts'

const pool = '0x10c4b04c78c9d4713877f36f0ded13ac61f487e1'
const unlimited = (1n << 128n) - 1n
const client = { readContract: async ({functionName}) => {
  switch (functionName) {
    case 'depositLimitsOn': return true
    case 'depositLimit': return [unlimited, unlimited]
    case 'deposited': return 0n
    default: throw Error('Unexpected read')
  }
} }
// Exercise the pinned SDK's normal output shape without a real proof or any network.
const build = symbol => buildShieldBoundIntent({ chainId: 99901, poolAddress: pool,
  asset: vaultPaymentAssets[symbol].address, amountWei: 5n, client,
  prove: async () => ({ proofBytes: '0xaabb' }) })

for (const [symbol, meta] of Object.entries(vaultPaymentAssets)) {
  test(symbol + ' never displays more than the app and live limits allow', () => {
    const cap = { on:true, room:unlimited, perDeposit:unlimited }
    assert.equal(depositCapacity(cap,symbol),meta.maxAmount)
    assert.equal(depositCapacity({...cap,room:3n},symbol),3n)
    assert.equal(depositCapacity({...cap,perDeposit:2n},symbol),2n)
    for (const change of [{room:undefined},{on:1},{perDeposit:1},{room:-1n},{perDeposit:0n}])
      assert.equal(depositCapacity({...cap,...change},symbol),0n)
  })
  test(symbol + ' accepts the pinned SDK deposit fields only for the reviewed payment', async () => {
    const intent = await build(symbol)
    const check = item => reviewedDeposit(item,99901,pool,symbol,5n)
    assert.deepEqual(check(intent),[meta.address,5n,intent.note.commitment,'0xaabb'])
    for (const change of [{chainId:99801},{intent:'unshield'},{plan:{amountWei:6n}},
      {note:{...intent.note,commitment:'0x'+'11'.repeat(32)}}])
      assert.throws(()=>check({...intent,...change}),/does not match/)
    for (const change of [{valueWei:1n},{poolAddress:meta.address},{fn:'transfer'},
      {args:[pool,5n,intent.note.commitment,'0xaabb']},{args:[meta.address,4n,intent.note.commitment,'0xaabb']},
      {args:[meta.address,5n,intent.note.commitment,'0xabc']}])
      assert.throws(()=>check({...intent,exec:{...intent.exec,...change}}),/does not match/)
  })
}

test('pending operations round trip through the encrypted journal before submission', async () => {
  const store = vaultJournal('offline-fixture')
  for (const kind of ['deposit','pay','receive','withdraw']) {
    const journal = {version:1,notes:[{secret:'fixture-only'}],outbox:[],operation:{kind,amount:'5',hash:undefined}}
    await store.save(journal)
    await confirmPendingJournal(store,journal)
    await assert.rejects(confirmPendingJournal(store,{...journal,notes:[]}),/Submission stopped/)
    await assert.rejects(confirmPendingJournal(store,{...journal,operation:null}),/Submission stopped/)
    assert.equal((await store.load()).notes.length,1)
  }
})
test('missing or unreadable records stop submission without echoing sensitive data', async () => {
  for (const load of [async()=>null,async()=>{throw Error('sensitive')}])
    await assert.rejects(confirmPendingJournal({load},{operation:{kind:'pay'}}),
      err=>err.message.includes('Submission stopped') && !err.message.includes('sensitive'))
})
