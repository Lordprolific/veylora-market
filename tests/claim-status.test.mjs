import assert from 'node:assert/strict'
import {test} from 'node:test'
import {applyClaimChecks,inspectLinks,trackable} from '../src/lib/claim-status.ts'
import {createGiveawayTicket,readGiveawayTicket} from '../src/lib/vault-giveaway.ts'
import {makeBoundNotePoseidon,encodeNotePackage,decodeNotePackage,notePackageToExport,verifyPaymentNoteBinding} from '@gloamtrade/sdk'
const asset='0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65'
const pool='0x10c4b04c78c9d4713877f36f0ded13ac61f487e1'
const hex=n=>'0x'+n.repeat(64)
const tracking={nullifier:hex('1'),amount:'5000000'}
const open='veylorag1.'+'a'.repeat(50)
const sent={hash:hex('2'),ticket:open,tracking}
const direct={hash:hex('3'),ticket:'gloam2t.'+'x'.repeat(80),tracking:{...tracking,nullifier:hex('4')}}
const invoice={...direct,hash:hex('5'),invoiceId:'invoice'}
const noRecover=async()=>assert.fail('tracking already present')

test('creator sees exactly one alert for a confirmed gift even after concurrent refresh and a new gift',async()=>{
 const j={outbox:[sent,direct,invoice],activity:[{id:sent.hash,direction:'sent'}]}
 const checked=await inspectLinks(j.outbox.filter(trackable),101n,noRecover,async (key,block)=>{
   assert.equal(block,100n)
   return key===tracking.nullifier
 })
 assert.equal(checked.length,2)
 const newer={...sent,hash:hex('6'),tracking:{...tracking,nullifier:hex('7')}}
 j.outbox.unshift(newer)
 assert.equal(applyClaimChecks(j,checked,'USDC'),true)
 assert.equal(applyClaimChecks(j,checked,'USDC'),false)
 assert.deepEqual(j.outbox,[newer,direct,invoice])
 assert.equal(j.activity.length,2)
 const alert=j.activity[0]
 assert.equal(alert.id,'claimed:'+sent.hash)
 assert.equal(alert.amount,'5')
 assert.equal(alert.asset,'USDC')
 assert.equal(alert.kind,'giveaway')
 assert.equal(alert.direction,'claimed')
 assert.ok(!alert.read)
 assert.ok(!JSON.stringify(alert).includes(open))
})
test('failed checks and unspent links stay available, claimed direct links leave the list',async()=>{
 const j={outbox:[sent,direct]}
 const failure=await inspectLinks(j.outbox,10n,noRecover,async()=>{throw Error('RPC offline')})
 assert.equal(applyClaimChecks(j,failure,'HYPE'),false)
 assert.deepEqual(j.outbox,[sent,direct])
 const checks=await inspectLinks(j.outbox,12n,noRecover,async key=>key===direct.tracking.nullifier)
 applyClaimChecks(j,checks,'HYPE')
 assert.deepEqual(j.outbox,[sent])
 assert.equal(j.activity[0].kind,'payment')
 assert.equal(j.activity[0].amount,'0.000000000005')
})
test('older open and answer-locked tickets recover the output nullifier locally',async()=>{
 const note=await makeBoundNotePoseidon(5000000n,asset)
 const pack=encodeNotePackage({...note,amountWei:'5000000',asset,pool,chainId:99901})
 for (const lock of [undefined,{mode:'digits',code:'0156'}]) {
   const ticket=await createGiveawayTicket(pack,lock)
   const entry={ticket,hash:hex('9')}
   const j={outbox:[entry]}
   assert.equal(trackable(entry),!lock)
   const recover=async value=>{
     const n=await notePackageToExport(decodeNotePackage(await readGiveawayTicket(value,lock?.code)))
     assert.equal(await verifyPaymentNoteBinding(n),true)
     return {nullifier:n.nullifier,amount:n.amountWei}
   }
   const checks=await inspectLinks([entry],90n,recover,async()=>false)
   assert.equal(applyClaimChecks(j,checks,'USDC'),true)
   assert.deepEqual(entry.tracking,{nullifier:note.nullifier,amount:'5000000'})
   assert.equal(trackable(entry),true)
   const claimed=await inspectLinks([entry],96n,noRecover,async key=>key===note.nullifier)
   assert.equal(applyClaimChecks(j,claimed,'USDC'),true)
   assert.equal(j.outbox.length,0)
 }
})
test('a bad answer or RPC failure cannot hide a link or trigger a fake alert',async()=>{
 const j={outbox:[{ticket:open,hash:sent.hash}]}
 const checks=await inspectLinks(j.outbox,90n,async()=>{throw Error('incorrect')},async()=>true)
 assert.equal(applyClaimChecks(j,checks,'HYPE'),false)
 assert.equal(j.outbox.length,1)
 assert.equal(j.activity,undefined)
})
