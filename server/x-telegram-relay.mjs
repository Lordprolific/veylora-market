export const HANDLE = 'veyloramarket'
const isId = value => typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value)
const compare = (a, b) => BigInt(a) === BigInt(b) ? 0 : BigInt(a) < BigInt(b) ? -1 : 1
export class RelayError extends Error {
  constructor(code, retryableSend = false) { super(code); this.retryableSend = retryableSend }
}

export function loadRelayConfig(env) {
  const cfg = { xKey: env.VEYLORA_X_BEARER, xId: env.VEYLORA_X_USER_ID,
    token: env.VEYLORA_TELEGRAM_BOT_TOKEN, chat: env.VEYLORA_TELEGRAM_CHAT_ID,
    topic: Number(env.VEYLORA_TELEGRAM_ANNOUNCEMENTS_ID), db: env.SUPABASE_URL || env.VITE_SUPABASE_URL,
    dbKey: env.SUPABASE_SERVICE_ROLE_KEY }
  if (!cfg.xKey || !isId(cfg.xId) || !/^\d+:[A-Za-z0-9_-]+$/.test(cfg.token ?? '') ||
      !/^-100[0-9]{5,16}$/.test(cfg.chat ?? '') || !Number.isSafeInteger(Number(cfg.chat)) ||
      !Number.isSafeInteger(cfg.topic) || cfg.topic < 2 || !cfg.dbKey ||
      !/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(cfg.db ?? '')) throw new RelayError('missing_configuration')
  cfg.db = cfg.db.replace(/\/$/, '')
  return cfg
}

export function makeRelayServices(cfg, fetcher = fetch) {
  const dbHeaders = { apikey: cfg.dbKey, Authorization: `Bearer ${cfg.dbKey}`,
    'Content-Type': 'application/json' }
  async function db(path, method, body) {
    const res = await fetcher(cfg.db + '/rest/v1/' + path, { method,
      headers: { ...dbHeaders, Prefer: 'return=representation' }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000), redirect: 'error' })
    if (!res.ok) throw new RelayError('state_service_error')
    const result = await res.json()
    if (!Array.isArray(result)) throw new RelayError('state_invalid')
    return result
  }
  return {
    async lock(lease) {
      return (await db('rpc/lock_x_telegram_relay','POST',{p_key:lease}))[0] ?? null
    },
    async save(lease, value) {
      const rows = await db('x_telegram_relay_state?id=eq.1&lease_key=eq.' + encodeURIComponent(lease) +
        '&lease_until=gt.' + encodeURIComponent(new Date().toISOString()),'PATCH',value)
      if (rows.length !== 1) throw new RelayError('lease_lost')
    },
    async list(state) {
      const posts = new Map()
      let pageToken
      for (let page = 0; page < 4; page++) {
        const url = new URL(`https://api.x.com/2/users/${cfg.xId}/tweets`)
        url.searchParams.set('max_results','25')
        url.searchParams.set('exclude','retweets')
        url.searchParams.set('tweet.fields','author_id,created_at,in_reply_to_user_id,referenced_tweets')
        if(state.after_id) url.searchParams.set('since_id',state.after_id)
        else url.searchParams.set('start_time',new Date(Date.parse(state.started_at)-60_000).toISOString().replace(/\.\d+Z$/,'Z'))
        if(pageToken) url.searchParams.set('pagination_token',pageToken)
        const res = await fetcher(url,{headers:{Authorization:`Bearer ${cfg.xKey}`},
          signal:AbortSignal.timeout(5000),redirect:'error'})
        if(!res.ok) throw new RelayError(`x_http_${res.status}`)
        const result = await res.json()
        if (result.errors?.length || !Number.isSafeInteger(result.meta?.result_count) ||
            (result.meta.result_count > 0 && !Array.isArray(result.data))) throw new RelayError('x_incomplete')
        for(const post of result.data ?? []) {
          if(!isId(post.id) || post.author_id !== cfg.xId || !Number.isFinite(Date.parse(post.created_at))) throw new RelayError('x_wrong_source')
          if(Date.parse(post.created_at) < Date.parse(state.started_at) ||
            (state.after_id && compare(post.id,state.after_id) <= 0)) continue
          posts.set(post.id,post)
        }
        pageToken=result.meta.next_token
        if(!pageToken) return [...posts.values()].sort((a,b)=>compare(a.id,b.id))
      }
      throw new RelayError('x_backlog_requires_review')
    },
    async post(id) {
      if(!isId(id)) throw new RelayError('invalid_post_id')
      let result, res
      try {
        res=await fetcher(`https://api.telegram.org/bot${cfg.token}/sendMessage`,{method:'POST',
          headers:{'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(6500),
          body:JSON.stringify({chat_id:cfg.chat,message_thread_id:cfg.topic,
            text:`https://x.com/${HANDLE}/status/${id}`,link_preview_options:{is_disabled:false}})})
        result=await res.json()
      } catch { throw new RelayError('telegram_delivery_uncertain') }
      if(!res.ok && result.ok === false && [400,401,403,429].includes(res.status))
        throw new RelayError(`telegram_http_${res.status}`,true)
      if(!res.ok || result.ok!==true || String(result.result?.chat?.id)!==cfg.chat ||
        result.result?.message_thread_id!==cfg.topic || result.result?.is_topic_message!==true ||
        !Number.isSafeInteger(result.result?.message_id) || result.result.message_id<=0)
        throw new RelayError('telegram_delivery_uncertain')
      return result.result.message_id
    }
  }
}

// Store only IDs. No Telegram updates are requested and no chat content is ingested.
export async function relayTick(services, lease, xId) {
  const state = await services.lock(lease)
  if(!state) return {status:'busy', sent:0}
  try {
    if(state.pending_id) throw new RelayError('delivery_requires_review')
    if(!Number.isFinite(Date.parse(state.started_at)) || (state.after_id && !isId(state.after_id))) throw new RelayError('state_invalid')
    let sent=0
    for(const post of (await services.list(state)).slice(0,4)) {
      const repost=post.referenced_tweets?.some(r=>r.type==='retweeted')
      const reply=post.referenced_tweets?.some(r=>r.type==='replied_to') || Boolean(post.in_reply_to_user_id)
      if(repost || (reply && post.in_reply_to_user_id!==xId)) {
        await services.save(lease,{after_id:post.id})
        continue
      }
      // Reserve before the external write. If the write's outcome is ambiguous, halt rather than duplicate it.
      await services.save(lease,{pending_id:post.id})
      let msg
      try { msg=await services.post(post.id) }
      catch (err) {
        if(err instanceof RelayError && err.retryableSend) await services.save(lease,{pending_id:null})
        throw err
      }
      await services.save(lease,{pending_id:null,after_id:post.id,last_telegram_id:msg})
      sent++
    }
    return {status:'checked',sent}
  } finally {
    await services.save(lease,{lease_key:null,lease_until:null}).catch(()=>{})
  }
}
