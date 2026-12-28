import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
const b=await build({entryPoints:['api/mcp.ts'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external'})
const entry={exports:{}}
Function('module','exports','require',b.outputFiles[0].text)(entry,entry.exports,createRequire(import.meta.url))
const {default:handler,run}=entry.exports
function call(method,params={},extra={},id=1){
 return handler({method:'POST',headers:{'content-type':'application/json'},body:{jsonrpc:'2.0',id,method,params},...extra},
 {setHeader(){},status(status){return {json:data=>({status,...data}),end:()=>({status})}}})
}
test('agents negotiate compatible MCP versions, support notifications and list read-only tools',async()=>{
 for(const protocolVersion of ['2025-03-26','2025-06-18','2025-11-25'])
  assert.equal((await call('initialize',{protocolVersion})).result.protocolVersion,protocolVersion)
 assert.equal((await call('notifications/initialized',{}, {body:{jsonrpc:'2.0',method:'notifications/initialized'}})).status,202)
 const {tools}= (await call('tools/list')).result
 assert.deepEqual(tools.map(x=>x.name),['swap_quote','market_snapshot','vault_link'])
 assert.ok(tools.every(t=>t.annotations.readOnlyHint&&!t.annotations.destructiveHint&&!t.inputSchema.additionalProperties))
})
test('no signature, arbitrary method or unknown fields enter the agent workflow',async()=>{
 assert.equal((await call('eth_sendTransaction')).error.code,-32601)
 assert.equal((await call('tools/call',{name:'sign',arguments:{}})).error.code,-32602)
 for(const args of [{action:'withdraw'},{action:'pay',recipient:'alice'},{action:'stake',asset:'ETH'},{action:'pay',url:'https://example.org'},{action:'swap',note:'sensitive'}]){
 const r=await call('tools/call',{name:'vault_link',arguments:args});assert.equal(r.result.isError,true);assert.ok(!JSON.stringify(r).includes('sensitive'))
 }
})
test('agent quotes enforce existing whole-entry size and precision checks before any RPC',async()=>{
 for(const amount of ['0','1e-4','0.100001','0.0000000000000000001',-1,0.001])await assert.rejects(run('swap_quote',{amount,from:'HYPE'}),/invalid/)
 await assert.rejects(run('swap_quote',{from:'USDC',amount:'0.0000001'}),/invalid/)
 await assert.rejects(run('market_snapshot',{market:'pay'}),/invalid/)
})
test('agent review links are allowlisted and never start a payment',async()=>{
 for(const action of ['stake','lend','borrow','swap','payroll','invoice','receive','giveaway','pay','funds']){
 const data=await run('vault_link',{action,asset:'USDC'})
 assert.equal(data.review,'https://veyloramarket.xyz/usdc/vault#vault-'+action)
 assert.equal(data.submitted,false)
 }
})
test('agent server rejects wrong origin, type, protocol and oversized requests',async()=>{
 assert.equal((await call('ping',{}, {method:'GET'})).status,405)
 assert.equal((await call('ping',{}, {headers:{origin:'https://example.org'}})).status,403)
 assert.equal((await call('ping',{}, {headers:{'content-type':'text/plain'}})).status,415)
 assert.equal((await call('ping',{}, {headers:{'content-type':'application/json','mcp-protocol-version':'bad'}})).status,400)
 assert.equal((await call('ping',{big:'a'.repeat(16500)})).status,400)
})
test('execution is isolated, signals only the fixed channel and never confirms settlement',async t=>{
 const opts={query:{execution:'1'}}
 const tools=(await call('tools/list',{},opts)).result.tools
 assert.equal(tools.length,1)
 assert.equal(tools[0].annotations.destructiveHint,true)
 const name='run_approved_payments',trigger='vr1_'+'a'.repeat(64)
 assert.equal((await call('tools/call',{name,arguments:{trigger}})).error.code,-32602)
 const send=args=>call('tools/call',{name,arguments:args},opts)
 for(const args of [{trigger:'bad'},{trigger,amount:'100'},{trigger,recipient:'x'}])assert.ok((await send(args)).result.isError)
 const old={...process.env}
 t.after(()=>{process.env=old})
 process.env.VITE_SUPABASE_ANON_KEY='test'
 process.env.VITE_SUPABASE_URL='https://example.supabase.co'
 let count=0
 t.mock.method(globalThis,'fetch',async(url,config)=>{
   assert.equal(url,'https://example.supabase.co/realtime/v1/api/broadcast')
   const {messages:[message]}=JSON.parse(config.body)
   assert.equal(message.event,'run')
   assert.deepEqual(message.payload,{trigger})
   assert.match(message.topic,/^vr-[0-9a-f]{64}$/)
   return {ok:++count===1}
 })
 const r=await send({trigger})
 assert.match(r.result.structuredContent.status,/unknown/)
 assert.ok(!JSON.stringify(r).includes(trigger))
 assert.ok((await send({trigger})).result.isError)
 assert.equal(count,2)
})
