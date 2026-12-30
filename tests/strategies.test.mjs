import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allocate, parseCash, cash } from '../src/lib/strategies.ts'
const w=['40','30','20','10']
test('balanced targets and active liquidity',()=>{
 const p=allocate('1000',w)
 assert.deepEqual(p.amounts.map(cash),['400','300','200','100'])
 assert.equal(cash(p.held),'100')
})
test('payroll plus operating reserve excluded first',()=>{
 const p=allocate('1000',w,'250','150')
 assert.deepEqual(p.amounts.map(cash),['240','180','120','460'])
 assert.equal(cash(p.held),'460')
 assert.equal(allocate('1000',w,'1000').held,1000000000n)
 assert.throws(()=>allocate('1000',w,'1000','0.000001'))
})
test('invalid budgets, amounts and weights cannot pass review',()=>{
 for (const x of ['0','','.','-2','NaN','1e3','1.1234567','0x11','1,000','1000000000000'])assert.throws(()=>allocate(x,w))
 for(const a of [[],['101','0','0','0'],['100','0','','0'],['20','20','20','20'],['-1','1','0','100'],['0.5','0.5','99','0']])assert.throws(()=>allocate('200',a))
})
test('conservation and cash floor for tiny and very large balances',()=>{
 for(let i=0;i<=100;i++) for(const b of ['0.000001','0.100003','999999999999.999999']){
 const p=allocate(b,[String(i),'0',String(100-i),'0'],'0.000001')
 assert.equal(p.amounts.reduce((a,n)=>a+n,0n),parseCash(b))
 assert.ok(p.amounts[3]>=p.floor)
 }
})
