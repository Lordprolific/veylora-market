import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadRelayConfig, makeRelayServices, relayTick, RelayError } from '../server/x-telegram-relay.mjs'
import handler from '../api/cron/x-to-telegram.mjs'

const xId='123'
const cfg={xId,xKey:'not-a-real-key',token:'123:fake',chat:'-1001234567890',topic:12,db:'https://example.supabase.co',dbKey:'fake'}
const fixture=({
  posts=[{id:'1'},{id:'2',in_reply_to_user_id:'456'},{id:'3',in_reply_to_user_id:xId},
    {id:'4',referenced_tweets:[{type:'retweeted'}]},{id:'5',referenced_tweets:[{type:'quoted'}]}],
  failure
}={})=>{
  const state={started_at:'2026-12-04T07:00:00Z',after_id:null}
  const delivered=[]
  return {state,delivered,
    lock:async()=>({...state}),
    save:async(_,value)=>{Object.assign(state,value)},
    list:async(s)=>posts.filter(p=>BigInt(p.id)>BigInt(s.after_id??0)),
    post:async id=>{ if(failure) throw failure(); delivered.push(id); return 100+Number(id) }}
}
test('sends original posts, self-thread replies and quotes once; skips external replies and reposts',async()=>{
  const f=fixture()
  await relayTick(f,'lease',xId)
  await relayTick(f,'lease',xId)
  await relayTick(f,'lease',xId)
  assert.deepEqual(f.delivered,['1','3','5'])
  assert.equal(f.state.after_id,'5')
  assert.equal(f.state.pending_id,null)
})
test('ambiguous write remains reserved; next run does not retry it',async()=>{
  const f=fixture({failure:()=>new RelayError('telegram_delivery_uncertain')})
  await assert.rejects(relayTick(f,'lease',xId),/telegram_delivery_uncertain/)
  assert.equal(f.state.pending_id,'1')
  await assert.rejects(relayTick(f,'lease',xId),/delivery_requires_review/)
  assert.equal(f.state.after_id,null)
})
test('definitive Telegram refusal clears reservation without advancing the cursor',async()=>{
  const f=fixture({failure:()=>new RelayError('telegram_http_429',true)})
  await assert.rejects(relayTick(f,'lease',xId),/telegram_http_429/)
  assert.equal(f.state.pending_id,null)
  assert.equal(f.state.after_id,null)
})
test('overlapping runs without a lease do not poll or post',async()=>{
  assert.deepEqual(await relayTick({lock:async()=>null},'other',xId),{status:'busy',sent:0})
})
test('X timeline uses activation cutoff and pinned author, dedupes and sorts losslessly',async()=>{
  const pages=[
    {meta:{result_count:3,next_token:'a'},data:[{id:'3',author_id:xId,created_at:'2026-12-04T07:00:01Z'},
      {id:'1',author_id:xId,created_at:'2026-12-04T06:59:59Z'},{id:'2',author_id:xId,created_at:'2026-12-04T07:00:00Z'}]},
    {meta:{result_count:1},data:[{id:'2',author_id:xId,created_at:'2026-12-04T07:00:00Z'}]}
  ]
  const svc=makeRelayServices(cfg,async url=>{
    assert.equal(url.hostname,'api.x.com')
    assert.equal(url.pathname,'/2/users/123/tweets')
    assert.equal(url.searchParams.get('start_time'),'2026-12-04T06:59:00Z')
    return Response.json(pages.shift())
  })
  assert.deepEqual((await svc.list({started_at:'2026-12-04T07:00:00Z'})).map(p=>p.id),['2','3'])
  const bad=makeRelayServices(cfg,async()=>Response.json({meta:{result_count:1},data:[{id:'2',author_id:'456',created_at:'2026-12-04T07:00:00Z'}]}))
  await assert.rejects(bad.list({started_at:'2026-12-04T07:00:00Z'}),/x_wrong_source/)
})
test('Telegram always targets the pinned topic and verifies the response topic',async()=>{
  const make=(thread)=>makeRelayServices(cfg,async(url,request)=>{
    assert.equal(new URL(url).hostname,'api.telegram.org')
    assert.deepEqual(JSON.parse(request.body),{chat_id:cfg.chat,message_thread_id:12,
      text:'https://x.com/veyloramarket/status/12345678901234567890',link_preview_options:{is_disabled:false}})
    return Response.json({ok:true,result:{chat:{id:Number(cfg.chat)},message_thread_id:thread,is_topic_message:true,message_id:10}})
  })
  assert.equal(await make(12).post('12345678901234567890'),10)
  await assert.rejects(make(2).post('12345678901234567890'),/telegram_delivery_uncertain/)
})
test('missing destination cannot fall back to General',()=>assert.throws(()=>loadRelayConfig({}),/missing_configuration/))
test('endpoint requires a secret and is off by default',async()=>{
  process.env.VEYLORA_X_RELAY_SECRET='a'.repeat(32)
  delete process.env.VEYLORA_X_RELAY_ENABLED
  const call=async authorization=>{
    let status
    return handler({method:'POST',headers:{authorization}}, {setHeader(){},status(c){status=c;return this},json(body){return {status,body}}})
  }
  assert.equal((await call()).status,401)
  assert.deepEqual(await call('Bearer '+'a'.repeat(32)),{status:200,body:{ok:true,status:'disabled'}})
  delete process.env.VEYLORA_X_RELAY_SECRET
})
