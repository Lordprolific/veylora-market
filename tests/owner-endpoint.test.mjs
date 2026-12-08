import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'esbuild'

const owner = '462df851-6769-4e0b-9f21-059391513a60'
const other = '28da1a07-f7b7-42cc-88fb-e3c9bcdefd2b'
const factor = '0c784596-049b-4dea-9f93-b60c575b77eb'
const session = 'ed2acd7e-63b0-41fd-8d12-30ad145fb9c0'

test('owner metrics require a current session verified by the pinned TOTP factor', async () => {
  const bund = await build({
    entryPoints:['api/owner-stats.ts'], bundle:true, platform:'node', format:'esm', write:false,
    plugins:[{ name:'fixture-services', setup(b) {
      b.onResolve({filter:/server\/(supabase|owner-metrics)\.js$/}, ({path})=>({path,namespace:'fixture'}))
      b.onLoad({filter:/.*/,namespace:'fixture'}, ({path})=>({contents:path.includes('supabase') ? `
        export class SupabaseRequestError extends Error {}
        export const bearerToken=(headers)=>headers.authorization?.replace(/^Bearer /,'')
        export const sendJson=(res,code,body)=>res.status(code).json(body)
        export const serviceClient=()=>({ auth:{
          getClaims:async()=>({data:{claims:globalThis.ownerFixture.claims}}),
          admin:{mfa:{listFactors:async()=>({data:{factors:globalThis.ownerFixture.factors}})}}
        },rpc:async(name,args)=>{const x=globalThis.ownerFixture;x.gates.push({name,args});return x.gate} })
        export const authenticatedUser=async(_, token)=>{if(token==='bad') throw new SupabaseRequestError(); return globalThis.ownerFixture.user}
      ` : `export const getOwnerMetrics=async()=>{globalThis.ownerFixture.reads++;return {accounts:{verified:4}}}`}))
    }}]
  })
  const { default: handler }=await import('data:text/javascript;base64,'+Buffer.from(bund.outputFiles[0].text).toString('base64'))
  const fixture=globalThis.ownerFixture={reads:0,gates:[],gate:{data:false},factors:[],user:{id:owner,email_confirmed_at:'2026-12-08'},
    claims:{sub:owner,aal:'aal2',session_id:session,exp:Math.floor(Date.now()/1000)+60}}
  const envs=['VEYLORA_OWNER_USER_ID','VEYLORA_OWNER_SETUP_ONLY','VEYLORA_OWNER_DASHBOARD_ENABLED','VEYLORA_OWNER_FACTOR_ID']
  const previous=envs.map(key=>process.env[key])
  const run=async(auth='valid',method='GET')=>{
    const out={headers:{}}
    await handler({method,headers:auth?{authorization:'Bearer '+auth}:{}},{
      setHeader:(k,v)=>out.headers[k]=v,status:(status)=>({json:(body)=>Object.assign(out,{status,body})})
    })
    assert.equal(out.headers['Cache-Control'],'private, no-store')
    return out
  }
  try {
    for(const key of envs) delete process.env[key]
    assert.equal((await run()).status,404)
    process.env.VEYLORA_OWNER_USER_ID=owner
    process.env.VEYLORA_OWNER_SETUP_ONLY='true'
    assert.deepEqual((await run()).body,{ok:false,code:'setup_verified'})
    process.env.VEYLORA_OWNER_DASHBOARD_ENABLED='true'
    assert.equal((await run()).status,404)
    process.env.VEYLORA_OWNER_FACTOR_ID=factor
    assert.equal((await run(null)).status,401)
    assert.equal((await run('bad')).status,401)
    assert.equal((await run('valid','POST')).status,405)
    fixture.user.id=other
    assert.equal((await run()).status,403)
    fixture.user.id=owner
    fixture.claims.session_id='missing'
    assert.equal((await run()).status,401)
    fixture.claims.session_id=session
    fixture.claims.aal='aal1'
    assert.deepEqual((await run()).body,{ok:false,code:'mfa',factorId:factor})
    assert.deepEqual(fixture.gates,[])
    fixture.claims.aal='aal2'
    assert.deepEqual((await run()).body,{ok:false,code:'mfa',factorId:factor})
    assert.deepEqual(fixture.gates[0],{name:'verify_veylora_owner_factor',args:{expected_owner:owner,expected_factor:factor,claimed_session:session}})
    fixture.gate={error:true}
    assert.equal((await run()).status,503)
    assert.equal(fixture.reads,0)
    fixture.gate={data:true}
    assert.deepEqual((await run()).body,{ok:true,accounts:{verified:4}})
    assert.equal(fixture.reads,1)
  } finally {
    for(const [index,key] of envs.entries()) if(previous[index]===undefined) delete process.env[key]; else process.env[key]=previous[index]
    delete globalThis.ownerFixture
  }
})
