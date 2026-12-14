import { createTransport, http, type Transport } from 'viem'

// No wallet permissions, signatures or broadcasts on the retrying transport.
const methods = [
  'eth_chainId', 'eth_blockNumber', 'eth_getCode', 'eth_call', 'eth_getLogs',
  'eth_getBalance', 'eth_getTransactionReceipt', 'eth_getTransactionByHash',
  'eth_getBlockByHash', 'eth_getBlockByNumber', 'eth_getTransactionCount',
  'eth_estimateGas', 'eth_gasPrice', 'eth_feeHistory', 'eth_maxPriorityFeePerGas',
]

export function readFailure(error: unknown) {
  let rpc = false
  for (let e = error, i = 0; e instanceof Error && i < 10; i++) {
    const cause = e as Error & { cause?: unknown; status?: number; code?: number; details?: string }
    if (cause.code === 4001 || cause.name === 'ContractFunctionRevertedError') return null
    if (['RpcRequestError', 'HttpRequestError', 'TimeoutError'].includes(cause.name)) {
      const detail = cause.details ?? ''
      if (/execution reverted|insufficient funds/i.test(detail) || cause.code === 3) return null
      if (/invalid (params|argument)|method not found|block range|too many (logs|results)|response size/i.test(detail)) return 'failed'
      if (cause.status === 429 || cause.code === 429 || cause.code === -32005 || /rate limit|too many requests/i.test(detail)) return 'busy'
      if (cause.name === 'TimeoutError' || cause.code === -32603 ||
        (cause.name === 'HttpRequestError' && (!cause.status || [408, 500, 502, 503, 504].includes(cause.status))) ||
        /temporar|timeout|timed out|header not found|unknown block|missing trie node|not yet available|upstream|connection reset|overload|service unavailable/i.test(detail)) return 'temporary'
      // Some gateways return a non-standard server code with no usable detail.
      if (cause.name === 'RpcRequestError' && cause.code !== undefined &&
        cause.code <= -32007 && cause.code >= -32099 && !/unsupported|invalid|unauthori[sz]ed|denied|forbidden/i.test(detail)) return 'temporary'
      rpc = true
    }
    e = cause.cause
  }
  return rpc ? 'failed' : null
}

async function retryPublicRead<T>(method: string, timeout: number, read: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!methods.includes(method)) throw new Error('Only public network reads are permitted.')
  const started = Date.now()
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw signal.reason
    try { return await read() }
    catch (error) {
      const kind = readFailure(error)
      if (!kind || kind === 'failed' || signal?.aborted ||
          attempt >= 2 || Date.now() - started >= timeout * 1.5) throw error
      const delay = (kind === 'busy' ? 1200 : 450) * 2 ** attempt
      await new Promise(resolve => setTimeout(resolve, delay + Math.random() * 250))
    }
  }
}

export function publicRpc(url: string, timeout = 15_000, fetchFn?: typeof fetch): Transport {
  const base = http(url, { timeout, fetchFn, retryCount: 0, fetchOptions: {
    credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error',
  } })
  return options => {
    const { config, value } = base(options)
    return createTransport({
      ...config, methods: { include: methods }, retryCount: 0,
      request: ((args, opts) => retryPublicRead(args.method, timeout, () => config.request(args, opts), opts?.signal)) as typeof config.request,
    }, value)
  }
}

export function networkMessage(error: unknown) {
  if (!readFailure(error) && !(error instanceof Error && /^(RPC Request failed|HTTP request failed|Tree sync on chain)/i.test(error.message))) return null
  return 'Network check failed. Refresh to check the latest status. If you already approved a transaction, check its activity before trying again.'
}
