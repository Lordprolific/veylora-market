// Classify only public network reads. Never display raw RPC payloads or note identifiers.
function readFailure(error: unknown) {
  let rpc = false
  for (let e = error, i = 0; e instanceof Error && i < 8; i++) {
    const cause = e as Error & { cause?: unknown; status?: number; code?: number; details?: string }
    if (cause.code === 4001 || cause.name === 'ContractFunctionRevertedError') return null
    if (['RpcRequestError', 'HttpRequestError', 'TimeoutError'].includes(cause.name)) {
      const detail = cause.details ?? ''
      if (/execution reverted/i.test(detail)) return null
      if (cause.status === 429 || cause.code === 429 || cause.code === -32005 || /rate limit|too many requests/i.test(detail)) return 'busy'
      if (cause.name === 'TimeoutError' || cause.code === -32603 ||
        (cause.name === 'HttpRequestError' && (!cause.status || [408, 500, 502, 503, 504].includes(cause.status))) ||
        /temporarily unavailable|timeout|timed out|header not found|unknown block|missing trie node/i.test(detail)) return 'temporary'
      rpc = true
    }
    e = cause.cause
  }
  return rpc ? 'failed' : null
}

export async function vaultRead<T>(stage: 'network' | 'balance' | 'fee', read: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await read() }
    catch (error) {
      const failure = readFailure(error)
      if (!failure) throw error
      if (!attempt && failure !== 'failed') {
        await new Promise(resolve => setTimeout(resolve, failure === 'busy' ? 1800 : 850))
        continue
      }
      const reason = failure === 'busy' ? 'Elysium is busy.' : 'Elysium could not complete the request.'
      throw new Error(`Vault ${stage} check failed. ${reason} Wait a moment, then refresh the Vault. Keep your browser data.`)
    }
  }
}
