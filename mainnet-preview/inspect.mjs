// Pinned metadata from @gloamtrade/sdk 0.15.0. This is an upstream
// reference only; it is not a VeyLora transaction target.
export const ELYSIUM_MAINNET = Object.freeze({
  chainId: 99901,
  rpc: 'https://rpc.elysium.kinetiq.xyz',
  sdk: '0.15.0',
  proofSystem: 'pq',
  vault: '0x10c4b04c78c9d4713877f36f0ded13ac61f487e1',
  deployBlock: 20559329,
})

async function read(method, params, fetcher, signal) {
  const r = await fetcher(ELYSIUM_MAINNET.rpc, {
    method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({jsonrpc:'2.0', id:1, method, params}), signal,
  })
  if (!r.ok) throw new Error('RPC unavailable')
  const data = await r.json()
  if (data.jsonrpc !== '2.0' || data.id !== 1 || data.error || typeof data.result !== 'string') {
    throw new Error('Unexpected response from RPC')
  }
  return data.result
}

export async function inspectElysium({ fetcher = globalThis.fetch, signal } = {}) {
  const cfg = ELYSIUM_MAINNET
  // Reject a wrong network before making any pool read.
  if (await read('eth_chainId', [], fetcher, signal) !== '0x' + cfg.chainId.toString(16)) {
    throw new Error('Wrong chain')
  }
  const tip = await read('eth_blockNumber', [], fetcher, signal)
  if (!/^0x[1-9a-f][0-9a-f]*$/i.test(tip) || BigInt(tip) < BigInt(cfg.deployBlock)) {
    throw new Error('Invalid or pre-deployment block')
  }
  const code = await read('eth_getCode', [cfg.vault, tip], fetcher, signal)
  if (!/^0x(?:[0-9a-f]{2})+$/i.test(code)) throw new Error('Upstream vault code missing')
  return { chainId: cfg.chainId, block: BigInt(tip), upstreamCodePresent: true }
}
