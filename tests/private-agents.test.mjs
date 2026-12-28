import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
const file='public/agents/veylora-private.mjs'
const tool=(name,args)=>({method:'tools/call',params:{name,arguments:args}})
const plan=args=>tool('private_plan',args)
const split=args=>tool('split_budget',args)
function run(...requests){
 const input=requests.map((r,id)=>typeof r==='string'?r:JSON.stringify({jsonrpc:'2.0',id,...r})).join('\n')+'\n'
 const result=spawnSync(process.execPath,[file],{input,encoding:'utf8',timeout:5000})
 assert.equal(result.status,0)
 assert.equal(result.stderr,'')
 return result.stdout.trim().split('\n').map(s=>JSON.parse(s))
}
test('setup checksum and private-only capabilities',()=>{
 const hash=createHash('sha256').update(readFileSync(file)).digest('hex')
 assert.ok(readFileSync('public/agents/index.html','utf8').includes(hash))
 const [init,list]=run({method:'initialize',params:{protocolVersion:'2025-06-18'}},{id:undefined,method:'notifications/initialized'},{method:'tools/list'})
 assert.equal(init.result.protocolVersion,'2025-06-18')
 assert.deepEqual(list.result.tools.map(t=>t.name),['private_plan','split_budget'])
 assert.ok(list.result.tools.every(t=>t.annotations.readOnlyHint&&!t.annotations.openWorldHint))
})
test('offline plan is ordered and constrained to official Vault routes',()=>{
 for(const asset of ['HYPE','USDC']){
 const steps=['invoice','payroll','pay','swap','stake','borrow']
 const [reply]=run(plan({asset,steps}))
 const data=reply.result.structuredContent
 assert.equal(data.submitted,false)
 assert.deepEqual(data.steps.map(x=>x.review),steps.map(x=>'https://veyloramarket.xyz'+(asset==='USDC'?'/usdc':'')+'/vault#vault-'+x))
 }
})
test('integer splits preserve remainders across both precisions',()=>{
 const [u,h]=run(split({asset:'USDC',total:'100',count:3}),split({asset:'HYPE',total:'0.000000000000000003',count:2}))
 assert.equal(u.result.structuredContent.each,'33.333333')
 assert.equal(u.result.structuredContent.unallocated,'0.000001')
 assert.equal(h.result.structuredContent.each,'0.000000000000000001')
 assert.equal(h.result.structuredContent.unallocated,'0.000000000000000001')
})
test('reject sensitive fields, invalid limits, external URLs and signing',()=>{
 const asset='USDC',steps=['pay']
 const responses=run(plan({asset,steps,recipient:'secret-test'}),plan({asset,steps:['https://example.org']}),plan({asset,steps:['withdraw']}),plan({asset,steps:[]}),plan({asset,steps:Array(7).fill('pay')}),...['0','501','1e2','0.0000001','-1',1].map(total=>split({asset,total,count:1})),split({asset,total:'100',count:101}),tool('sign',{}))
 assert.ok(responses.every(r=>r.error||r.result.isError))
 assert.ok(!JSON.stringify(responses).includes('secret-test'))
})
test('server recovers after malformed and oversized input',()=>{
 const [a,b,c]=run('{','X'.repeat(20000),{method:'ping'})
 assert.equal(a.error.code,-32700)
 assert.equal(b.error.code,-32700)
 assert.equal(c.id,2)
})
