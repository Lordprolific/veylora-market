import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { build } from 'esbuild'
import { blindRelayPass, passModulusBits, passSuite, verifyRelayPass } from '../src/lib/hype-relay-pass.ts'

const bundle = await build({ entryPoints:['api/hype-relay-pass.ts'], bundle:true, platform:'node', format:'cjs', write:false })
const entry = { exports:{} }
Function('module','exports','require',bundle.outputFiles[0].text)(entry,entry.exports,createRequire(import.meta.url))

test('verified test wallet replenishes blind passes after the first four without a quota RPC', async () => {
  const { publicKey, privateKey } = await passSuite.generateKey({ publicExponent:Uint8Array.of(1,0,1), modulusLength:passModulusBits })
  const pool = '0x' + '22'.repeat(20), wallet = '0x' + '33'.repeat(20)
  const env = {
    VERCEL_ENV:'production', HYPE_RELAY_PASS_ENABLED:'true', HYPE_VAULT_ADDRESS:pool,
    SUPABASE_URL:'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY:'fixture-service-key',
    HYPE_RELAY_PASS_SIGNING_JWK:JSON.stringify(await crypto.subtle.exportKey('jwk',privateKey)),
  }
  const old = Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]))
  const previousFetch = globalThis.fetch
  const paths = []
  Object.assign(process.env,env)
  globalThis.fetch = async input => {
    const path = new URL(input).pathname
    paths.push(path)
    const json = value => Response.json(value)
    if (path==='/auth/v1/user') return json({id:'fixture-user',aud:'authenticated'})
    if (path==='/rest/v1/elysium_identities') return json([{identity_address:wallet}])
    throw new Error('Unexpected issuer lookup')
  }
  try {
    const ids = new Set()
    for(let batchIndex=0;batchIndex<2;batchIndex++){
      const batch = await Promise.all(Array.from({length:4},()=>blindRelayPass(publicKey,pool)))
      let status, body
      await entry.exports.default({method:'POST',headers:{host:'test.invalid',origin:'https://test.invalid','content-type':'application/json',authorization:'Bearer fixture-token'},body:{blinded:batch.map(p=>p.blinded)}},{
        status(value){status=value;return this},json(value){body=value}
      })
      assert.equal(status,200,JSON.stringify(body))
      for (const [i,pass] of batch.entries()) ids.add(await verifyRelayPass(publicKey,pool,await pass.finalize(body.signatures[i])))
    }
    assert.equal(ids.size,8)
    assert.deepEqual(paths,['/auth/v1/user','/rest/v1/elysium_identities','/auth/v1/user','/rest/v1/elysium_identities'])
  } finally {
    globalThis.fetch=previousFetch
    for(const [key,value] of Object.entries(old)) if(value===undefined) delete process.env[key]; else process.env[key]=value
  }
})
