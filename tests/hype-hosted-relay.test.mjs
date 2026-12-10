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
const { default: handler, parseRelayPayload, permitsRelayWallet } = entry.exports
const hex = (length, nibble = '1') => '0x' + nibble.repeat(length * 2)
const input = { action: 'transfer', chainId: 99801, proof: hex(256), root: hex(32), nullifier: hex(32, '2'), commitments: [hex(32, '3'), hex(32, '4')] }

test('hosted previews default to a closed wallet allowlist', () => {
  const tester = hex(20, 'a')
  assert.equal(permitsRelayWallet('preview', undefined, tester), false)
  assert.equal(permitsRelayWallet('preview', 'malformed,' + tester, tester), true)
  assert.equal(permitsRelayWallet('preview', tester, hex(20, 'b')), false)
  assert.equal(permitsRelayWallet(undefined, undefined, tester), false)
  assert.equal(permitsRelayWallet('production', undefined, tester), true)
  assert.equal(permitsRelayWallet('production', undefined, 'malformed'), false)
})

test('accepts the Elysium Testnet transfer shape and rejects other chains, actions and invalid proofs', () => {
  assert.equal(parseRelayPayload(input).functionName, 'transfer')
  for (const patch of [{ chainId: 99901 }, { action: 'memo' }, { proof: hex(255) }, { commitments: [hex(32)] }]) {
    assert.throws(() => parseRelayPayload({ ...input, ...patch }))
  }
})

test('bounds public exit amount and accepts only the native test asset', () => {
  const exit = { ...input, action: 'unshield', asset: hex(20, '0'), to: hex(20), amount: '100000000000000000' }
  assert.equal(parseRelayPayload(exit).functionName, 'unshield')
  assert.throws(() => parseRelayPayload({ ...exit, amount: '100000000000000001' }))
  assert.throws(() => parseRelayPayload({ ...exit, asset: hex(20, '2') }))
})

test('closed, anonymous and nonmatching-origin requests stop before the relay or database', async () => {
  const env = process.env.HYPE_RELAY_FUNCTION_ENABLED
  const request = async (headers = {}) => {
    let status
    await handler({ method: 'POST', headers, body: input }, {
      status(value) { status = value; return this },
      json() {},
    })
    return status
  }
  try {
    process.env.HYPE_RELAY_FUNCTION_ENABLED = 'false'
    assert.equal(await request(), 503)
    process.env.HYPE_RELAY_FUNCTION_ENABLED = 'true'
    assert.equal(await request(), 401)
    assert.equal(await request({ host: 'preview.example', origin: 'https://other.example',
      'content-type': 'application/json', authorization: 'Bearer dummy-test-token' }), 403)
  } finally {
    if (env === undefined) delete process.env.HYPE_RELAY_FUNCTION_ENABLED
    else process.env.HYPE_RELAY_FUNCTION_ENABLED = env
  }
})

test('pass preview rejects login cookies, bearer credentials and missing passes without falling back to account sign-in', async () => {
  const names = ['HYPE_RELAY_FUNCTION_ENABLED','HYPE_RELAY_PASS_PREVIEW','HYPE_RELAY_PASS_ENABLED','VERCEL_ENV']
  const env = Object.fromEntries(names.map(name => [name, process.env[name]]))
  const headers = { host:'preview.example', origin:'https://preview.example', 'content-type':'application/json' }
  const request = async (extra) => {
    let status, body
    await handler({ method:'POST', headers:{...headers,...extra}, body:input }, {
      status(value) { status=value; return this }, json(value) { body=value },
    })
    return {status,body}
  }
  try {
    process.env.HYPE_RELAY_FUNCTION_ENABLED = 'true'
    process.env.HYPE_RELAY_PASS_PREVIEW = 'true'
    process.env.VERCEL_ENV = 'preview'
    for (const extra of [{ authorization:'Bearer dummy-test-token' },{ cookie:'session=dummy-test-token' }]) {
      assert.equal((await request(extra)).status,400)
    }
    const noPass=await request({})
    assert.equal(noPass.status,401)
    assert.match(noPass.body.error,/one-time relay pass/)
    process.env.VERCEL_ENV = 'production'
    delete process.env.HYPE_RELAY_PASS_ENABLED
    assert.equal((await request({})).status,401)
    process.env.HYPE_RELAY_PASS_ENABLED = 'true'
    assert.equal((await request({authorization:'Bearer dummy-test-token'})).status,400)
    assert.match((await request({})).body.error,/one-time relay pass/)
  } finally {
    for (const name of names) {
      if (env[name] === undefined) delete process.env[name]
      else process.env[name] = env[name]
    }
  }
})

test('USDC preview relays only canonical Elysium test USDC withdrawals in six-decimal units', () => {
  const asset = '0x7d29d8047b905000459c0e80c34a26ceedcb47b2'
  const exit = { ...input, action: 'unshield', asset, to: hex(20), amount: '1000000' }
  assert.throws(() => parseRelayPayload(exit))
  assert.equal(parseRelayPayload(exit, 'USDC').args[3], asset)
  assert.equal(parseRelayPayload(exit, 'USDC').args[5], 1000000n)
  for (const patch of [{ asset: hex(20, '0') }, { amount: '1000001' }, { chainId: 99901 }]) {
    assert.throws(() => parseRelayPayload({ ...exit, ...patch }, 'USDC'))
  }
})
