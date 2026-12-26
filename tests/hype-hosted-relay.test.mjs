import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'

const bundle = await build({
  entryPoints: ['api/hype-relay.ts'], bundle: true, platform: 'node', format: 'cjs', write: false,
})
const entry = { exports: {} }
Function('module', 'exports', 'require', bundle.outputFiles[0].text)(
  entry, entry.exports, (await import('node:module')).createRequire(import.meta.url),
)
const {default:handler,relayRequest}=entry.exports
const hex=(size,n='1')=>'0x'+n.repeat(size*2)
const raw={action:'transfer',chainId:99901,pool:'0x10c4b04c78c9d4713877f36f0ded13ac61f487e1',proof:hex(152832),root:hex(32),nullifier:hex(32,'2'),commitments:[hex(32,'3'),hex(32,'4')]}
test('only Gloam PQ mainnet transfers are forwarded, without invoice or account metadata',()=>{
  assert.deepEqual(relayRequest({...raw,delivery:'private',authorization:'private'},false),raw)
  for(const bad of [{chainId:99801},{action:'deposit'},{pool:hex(20)},{proof:hex(256)},{proof:hex(262145)},{commitments:[]},{proof:'0x535455425051'+'ab'.repeat(300)}])
    assert.equal(relayRequest({...raw,...bad},false),undefined)
})
test('withdrawals bind the asset, destination and Vault cap',()=>{
  for(const [stable,asset,max] of [[false,hex(20,'0'),10n**17n],[true,'0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65',500_000_000n]]){
    const exit={...raw,action:'unshield',to:hex(20),asset,amount:String(max)}
    assert.equal(relayRequest(exit,stable).asset,asset)
    if(stable) assert.equal(relayRequest({...exit,amount:'5000000'},true).amount,'5000000')
    assert.equal(relayRequest(exit,!stable),undefined)
    for(const bad of [{amount:String(max+1n)},{amount:'0'},{to:hex(20,'0')}])assert.equal(relayRequest({...exit,...bad},stable),undefined)
  }
})
test('relay permits only the configured branch and database for each environment',async()=>{
  const res={setHeader(){},status(n){return {json:()=>n}}}
  const prod='https://astlmmgjanedcixwsoqs.supabase.co'
  const preview='https://qslnhdirvwkeqwztptmp.supabase.co'
  const branch='dot/usdc-dual-vault-candidate'
  const original=process.env
  try {
    for(const [env,ref,url,expected] of [
      ['development','main',prod,404],['production',branch,prod,404],
      ['production','main',preview,404],['preview',branch,prod,404],
      ['preview','main',preview,404],['production','main',prod,405],['preview',branch,preview,405]
    ]){
      process.env={...original,VERCEL_ENV:env,VERCEL_GIT_COMMIT_REF:ref,SUPABASE_URL:url}
      // Unsupported method reaches method validation only after passing the environment guard.
      assert.equal(await handler({method:'OPTIONS',headers:{}},res),expected)
      if(expected===404)assert.equal(await handler({method:'GET',headers:{}},res),404)
    }
    process.env={...original,VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',SUPABASE_URL:prod}
    delete process.env.VITE_VAULT_SERIES
    const request={method:'POST',headers:{},body:{action:'swap'}}
    assert.equal(await handler(request,res),400)
    process.env.VITE_VAULT_SERIES=''
    assert.equal(await handler(request,res),403)
    assert.equal(await handler({...request,body:{action:'swapExit'}},res),400)
  } finally { process.env=original }
})

test('VEYLORA withdrawals require the token route and support 18-decimal amounts above one token',()=>{
  const exit={...raw,action:'unshield',asset:'0xdc81d7174281d124613b2f3add080077f776575d',amount:String(12345n*10n**18n),to:hex(20,'3')}
  assert.equal(relayRequest(exit,'veylora').amount,exit.amount)
  for(const stable of [true,false])assert.equal(relayRequest(exit,stable),undefined)
  for(const bad of [{asset:hex(20,'0')},{asset:'0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65'},{amount:'0'},{amount:String(10n**27n+1n)}])
    assert.equal(relayRequest({...exit,...bad},'veylora'),undefined)
})
