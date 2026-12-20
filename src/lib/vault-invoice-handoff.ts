// Same-origin, same verified session only. This channel can open review, never
// confirm a payment. Do not send a credential, private note, or claim code.
const invoicePrefix = /^#vault\/(?:(?:usdc|veylora)-)?invoice\//
const idPattern = /^[0-9a-f-]{36}$/i
const validInvoice = (value: unknown): value is string =>
  typeof value === 'string' && invoicePrefix.test(value) && value.length <= 6300
type Message = { type?: string; request?: string; target?: string; hash?: string }
const channelName = (scope: string) => 'veylora:vault-invoice:v1:' + scope

export function watchInvoiceHandoff(scope: string, prepare: (hash: string) => Promise<(() => void) | null>) {
  const local = crypto.randomUUID()
  const channel = new BroadcastChannel(channelName(scope))
  let closed = false
  const outstanding = new Map<string, number>()
  channel.onmessage = async ({ data }: MessageEvent<Message>) => {
    if (!data || typeof data.request !== 'string' || !idPattern.test(data.request)) return
    const request = data.request
    if (data.type === 'find') {
      const now = Date.now()
      for (const [id, deadline] of outstanding) if (deadline <= now) outstanding.delete(id)
      if (outstanding.size >= 12) return
      outstanding.set(request, now + 4000)
      channel.postMessage({ type: 'ready', request, target: local })
    } else if (data.type === 'review' && data.target === local && validInvoice(data.hash)) {
      const deadline = outstanding.get(request)
      outstanding.delete(request)
      if (!deadline || Date.now() >= deadline) return
      const apply = await prepare(data.hash).catch(() => null)
      if (!apply || closed || Date.now() >= deadline) return
      apply()
      if (!closed) channel.postMessage({ type: 'opened', request, target: local })
    }
  }
  return () => { closed = true; channel.close() }
}

export function sendInvoiceHandoff(scope: string, hash: string, signal: AbortSignal) {
  if (!validInvoice(hash) || signal.aborted || typeof BroadcastChannel === 'undefined') return Promise.resolve(false)
  return new Promise<boolean>(resolve => {
    let channel: BroadcastChannel
    try { channel = new BroadcastChannel(channelName(scope)) } catch { resolve(false); return }
    const request = crypto.randomUUID()
    let target = ''
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (ok: boolean) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      channel.close()
      resolve(ok)
    }
    const abort = () => finish(false)
    signal.addEventListener('abort', abort, { once: true })
    channel.onmessage = ({ data }: MessageEvent<Message>) => {
      if (!data || data.request !== request || typeof data.target !== 'string' || !idPattern.test(data.target)) return
      if (data.type === 'opened' && data.target === target) finish(true)
      else if (data.type === 'ready' && !target) {
        // One handoff, one destination. Do not fan out a review if a slow
        // browser is still checking its wallet or session.
        target = data.target
        clearTimeout(timer)
        channel.postMessage({ type: 'review', request, target, hash })
        timer = setTimeout(() => finish(false), 4300)
      }
    }
    timer = setTimeout(() => finish(false), 600)
    channel.postMessage({ type: 'find', request })
  })
}
