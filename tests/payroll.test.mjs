import test from 'node:test'
import assert from 'node:assert/strict'
import {generateReceiveKey,proofContext} from '@gloamtrade/sdk'
import {parsePayroll,updateBook,canFund,nextRow,total,report} from '../src/lib/payroll.ts'
import {inspectFunds,threshold} from '../src/lib/funds.ts'
const csv='name,amount,destination\n'
const rows=parsePayroll(csv+'"Doe, Sam",0.01,LINK\nAlex,0.02,LINK','USDC')
const plan={id:'a',rows,due:'2027-01-31',end:'2027-05-31',frequency:'monthly',anchor:31,cap:'0.03'}
const start={start:'a',due:plan.due}
function create(){
  const book={batches:[],plans:[]}
  updateBook(book,{save:structuredClone(plan)},'USDC',plan.due)
  return book
}
test('payroll accepts SDK receive keys and requires deliberate links',async()=>{
 const {tag}=await generateReceiveKey({postQuantum:true})
 const list=parsePayroll(csv+'A,1,'+tag,'USDC')
 assert.match(list[0].destination,/^veylorar2/)
 for(const bad of ['A,1,'+tag+'\nB,2,'+tag,'A,1,LINK\na,1,LINK','A,1,','B,1,0x123','=formula,1,LINK','B,0,LINK','B,0.0000001,LINK','A,1,LINK,','A,501,LINK'])assert.throws(()=>parsePayroll(csv+bad,'USDC'))
})
test('exact arithmetic and fragmented balance preflight',()=>{
 assert.equal(total(rows,'USDC'),'0.03')
 assert.equal(canFund(rows,['15000','15000'],'USDC'),false)
 assert.ok(canFund(rows,['30000'],'USDC'))
 assert.throws(()=>updateBook(create(),{save:{...plan,id:'b',cap:'0.029999'}},'USDC',plan.due))
})
test('pending row cannot skip or replay across recovery, reports omit secrets',()=>{
 const book=create()
 updateBook(book,start,'USDC',plan.due)
 const b=book.batches[0]
 assert.throws(()=>nextRow(book,b.id,1))
 nextRow(book,b.id,0).hash='0x01'
 const restored=JSON.parse(JSON.stringify(book))
 assert.throws(()=>nextRow(restored,b.id,0))
 assert.equal(nextRow(restored,b.id,1).name,'Alex')
 assert.throws(()=>updateBook(restored,start,'USDC',plan.due))
 updateBook(restored,{cancel:b.id},'USDC',plan.due)
 assert.throws(()=>nextRow(restored,b.id,1))
 assert.match(report(restored.batches[0],'USDC'),/confirmed,0x01/)
 assert.doesNotMatch(report(b,'USDC'),/LINK|ticket|veylorar2/)
})
test('monthly scheduling preserves anchor, skips missed cycles and expires',()=>{
 const book=create()
 assert.throws(()=>updateBook(book,start,'USDC','2027-01-30'))
 updateBook(book,start,'USDC',plan.due)
 assert.equal(book.plans[0].due,'2027-02-28')
 updateBook(book,{cancel:book.batches[0].id},'USDC',plan.due)
 updateBook(book,{start:'a',due:'2027-02-28'},'USDC','2027-03-01')
 assert.equal(book.plans[0].due,'2027-03-31')
 updateBook(book,{cancel:book.batches[0].id},'USDC',plan.due)
 assert.throws(()=>updateBook(book,{start:'a',due:'2027-03-31'},'USDC','2027-06-01'))
})
test('proof preflight binds deal, expiry, asset and amount, rejects duplicate inputs',()=>{
 const t={pool:'0x10c4b04c78c9d4713877f36f0ded13ac61f487e1',chainId:99901,amount:'1',symbol:'HYPE',verifier:'buyer-123'}
 const a={format:'VeyLora-funds-1',expiresAt:1000,publicSignals:['1','0',threshold(t).toString(),proofContext({...t,kind:'funds',expiresAt:1000}).toString(),'7','0','0','0']}
 const raw=JSON.stringify(a)
 assert.equal(inspectFunds(raw,t,200).inputs.length,1)
 for(const patch of [{verifier:'buyer-456'},{chainId:1},{symbol:'USDC'},{amount:'2'}])assert.throws(()=>inspectFunds(raw,{...t,...patch},200))
 assert.throws(()=>inspectFunds(raw,t,1000))
 a.publicSignals[5]='7'
 assert.throws(()=>inspectFunds(JSON.stringify(a),t,200))
})

test('templates show asset-specific examples and reject leftover sample rows',async()=>{
 const {payrollTemplate}=await import('../src/lib/payroll.ts')
 for(const asset of ['USDC','HYPE']){
   const template=payrollTemplate(asset)
   assert.ok(template.includes(asset==='USDC'?',50,LINK':',0.01,LINK'))
   for(const line of template.trim().split('\r\n').slice(1)){
     assert.throws(()=>parsePayroll(csv+line,asset),/example row/)
   }
   assert.throws(()=>parsePayroll(csv+'A,0.01,PASTE_RECEIVE_TAG_HERE',asset),/example row/)
 }
})
