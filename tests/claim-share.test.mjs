import assert from 'node:assert/strict'
import test from 'node:test'
import { createClaimShare, resolveClaimShare, sealClaimShare, openClaimShare, readClaimShareKey } from '../src/lib/claim-share.ts'
import { createGiveawayTicket, readGiveawayTicket } from '../src/lib/vault-giveaway.ts'
import { parseVaultLink, vaultLink } from '../src/lib/hype-payment-links.ts'

const origin='https://veyloramarket.xyz', pool='0x'+'22'.repeat(20)
const note='gloam1.'+'a'.repeat(500)
const payment='veylorap1.'+'a'.repeat(5992)
const locked=await createGiveawayTicket(note,{mode:'digits',code:'0216'})
const opened=await createGiveawayTicket(note)

test('short shares round trip on both branded routes without exposing a key or ticket to the API',async()=>{
  const rows=new Map()
  const old=globalThis.fetch
  let writes=0
  globalThis.fetch=async (url,init)=>{
    assert.equal(url,'/api/hype-claim-link')
    assert.equal(init.credentials,'omit')
    assert.equal(init.referrerPolicy,'no-referrer')
    assert.equal(init.cache,'no-store')
    assert.equal(init.method,'POST')
    assert.equal(Object.keys(init.headers).length,1)
    const p=JSON.parse(init.body)
    assert.match(p.id,/^[0-9a-f]{64}$/)
    assert(!init.body.includes('veylora'))
    if(p.box){ assert.deepEqual(Object.keys(p),['id','box']); writes++; rows.set(p.id,p.box); return Response.json({ok:true}) }
    assert.deepEqual(Object.keys(p),['id'])
    return rows.has(p.id) ? Response.json({box:rows.get(p.id)}) : new Response(null,{status:404})
  }
  try{
    for(const [kind,ticket] of [['claim',payment],['giveaway',opened],['giveaway',locked]]){
      const url=new URL(await createClaimShare(origin,kind,ticket))
      assert.equal(url.pathname,'/'+kind)
      assert.ok(url.href.length<80)
      assert.equal(url.search,'')
      assert.equal(await resolveClaimShare(kind,url.hash.slice(1)),ticket)
      assert.equal(parseVaultLink(new URL(vaultLink(origin,{kind,ticket})).hash,pool).ticket,ticket)
      const opposite=kind==='claim'?'giveaway':'claim'
      await assert.rejects(()=>resolveClaimShare(opposite,url.hash.slice(1)),/could not be found/)
    }
    assert.equal(writes,3)
    await assert.rejects(()=>readGiveawayTicket(locked,'1234'),/did not unlock/)
    assert.equal(await readGiveawayTicket(locked,'0216'),note)
  }finally{globalThis.fetch=old}
})

test('wrong key, malformed fragments and modified envelopes fail closed',async()=>{
 const a=await sealClaimShare('giveaway',opened)
 const b=await sealClaimShare('giveaway',opened)
 assert.notEqual(a.id,b.id)
 assert.notEqual(a.box,b.box)
 assert.throws(()=>readClaimShareKey('a'.repeat(42)))
 await assert.rejects(()=>openClaimShare('giveaway',readClaimShareKey(b.fragment),a.box))
 const changed=(a.box.startsWith('A')?'B':'A')+a.box.slice(1)
 await assert.rejects(()=>openClaimShare('giveaway',readClaimShareKey(a.fragment),changed))
})
