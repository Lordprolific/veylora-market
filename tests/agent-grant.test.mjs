import test from 'node:test'
import assert from 'node:assert/strict'
import {grant} from '../src/lib/agent-grant.ts'
const row={name:'A',amount:'1.000001',destination:'veylorar2.'+'A'.repeat(1666)}
const batch={id:'a',due:'2026-12-28',rows:[row,{...row,name:'B'}]}
test('cap is enforced in token units and locked to the authorised rows',()=>{
 assert.throws(()=>grant(batch,'USDC','2.000001',5))
 for(const cap of ['-1','2.0000021','1e6','0','']) assert.throws(()=>grant(batch,'USDC',cap,5))
 const a=grant(batch,'USDC','2.000002',5)
 assert.throws(()=>a.reserve(0))
 a.start()
 assert.throws(()=>a.start())
 assert.throws(()=>a.reserve(1))
 const check=a.reserve(0)
 check(row)
 for(const change of [{name:'other'},{amount:'2'},{destination:'LINK'},{hash:'0x1234'}]) assert.throws(()=>check({...row,...change}))
 assert.throws(()=>a.reserve(0))
 a.reserve(1)(batch.rows[1])
 assert.throws(()=>a.reserve(2))
})
test('revoke or expiry blocks even a payout reserved before proving',()=>{
 let time=0
 const a=grant(batch,'USDC','3',5,Date.now(),()=>time)
 a.start()
 const validate=a.reserve(0)
 time=300000
 assert.throws(()=>validate(row))
 const b=grant(batch,'USDC','3',5)
 b.start()
 const signed=b.reserve(0)
 b.revoke()
 assert.throws(()=>signed(row))
 assert.throws(()=>b.reserve(1))
})
test('new inbox-only runs and bounded expiry required',()=>{
 for(const change of [{cancelled:true},{rows:[{...row,destination:'LINK'}]},{rows:[{...row,hash:'0x123'}]},{rows:[]}]){
  assert.throws(()=>grant({...batch,...change},'USDC','3',5))
 }
 assert.throws(()=>grant(batch,'USDC','3',500))
 assert.throws(()=>grant(batch,'VEYLORA','3',5))
 const small={...batch,rows:[{...row,amount:'0.000000000000000001'}]}
 grant(small,'HYPE','0.000000000000000001',5)
 assert.throws(()=>grant(small,'HYPE','0',5))
})
