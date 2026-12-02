import { createServer } from 'node:http'
import {
  createPublicClient, createWalletClient, defineChain, getAddress, http, isAddress, keccak256, parseAbi, parseEther, parseGwei, zeroAddress,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

const ID = 99801
const RPC = 'https://testnet-rpc.elysium.kinetiq.xyz'
const local = process.argv.includes('--local')
const rpc = local ? 'http://127.0.0.1:4778' : RPC
const chain = defineChain({ id: ID, name: 'Elysium Testnet', testnet: true, nativeCurrency: { name: 'Test HYPE', symbol: 'HYPE', decimals: 18 }, rpcUrls: { default: { http: [rpc] } } })
const api = createPublicClient({ chain, transport: http(rpc, { timeout: 12_000, retryCount: 0 }) })
const checksum = process.env.HYPE_VAULT_CODE_HASH ?? ''
const address = process.env.HYPE_VAULT_ADDRESS ?? ''
if (!isAddress(address) || address === zeroAddress || !/^0x[\da-f]{64}$/i.test(checksum)) throw new Error('A verified test vault address and runtime hash are required.')
const pool = getAddress(address)
const port = Number(process.env.PORT || 4779)
const origins = new Set((process.env.HYPE_RELAY_ORIGINS || '').split(',').filter(Boolean).map(value => {
  const url = new URL(value.trim())
  if (url.origin !== value.trim() || (!local && url.protocol !== 'https:')) throw new Error('Allow only exact web origins.')
  return url.origin
}))
if (!origins.size) throw new Error('HYPE_RELAY_ORIGINS is required.')
const transport = http(rpc, { timeout: 12_000, retryCount: 0 })
const unsigned = createWalletClient({ chain, transport })
const key = process.env.HYPE_RELAY_KEY
if (!local && !/^0x[\da-f]{64}$/i.test(key ?? '')) throw new Error('A dedicated test-only relay key is required.')
const account = local ? (await unsigned.getAddresses())[2] : privateKeyToAccount(key)
if (!account) throw new Error('Relay account is unavailable.')
const wallet = createWalletClient({ account, chain, transport })
const relayer = typeof account === 'string' ? account : account.address
const code = await api.getCode({ address: pool })
if (await api.getChainId() !== ID || !code || keccak256(code).toLowerCase() !== checksum.toLowerCase()) throw new Error('Chain or vault runtime does not match.')
const funcs = parseAbi([
  'function transfer(bytes proof,bytes32 root,bytes32 nullifier,bytes32[2] newCommitments)',
  'function unshield(bytes proof,bytes32 root,bytes32 nullifier,address asset,address to,uint256 amount)',
  'function isSpent(bytes32 nullifier) view returns(bool)',
])
const MAX_BODY = 8192
const MAX_GAS = 2_500_000n
const MIN_BALANCE = parseEther('0.001')
const MAX_FEE = parseGwei('5')
const retryWindow = 60_000
const confirmedOrSubmitted = new Map()
const rate = new Map()
let active = false
let lastCall = 0
let tally = 0
let needsNonceReview = false

class Reject extends Error { constructor(message, code = 'rejected', status = 400) { super(message); this.code = code; this.status = status } }
const assertHex = (s, bytes) => typeof s === 'string' && new RegExp('^0x[0-9a-fA-F]{'+2*bytes+'}$').test(s)
function parse(body) {
  if (!body || typeof body !== 'object' || body.chainId !== ID || !assertHex(body.proof, 256) || !assertHex(body.root, 32) || !assertHex(body.nullifier, 32)) throw new Reject('Invalid test relay request.')
  const args = [body.proof, body.root, body.nullifier]
  if (body.action === 'transfer') {
    if (!Array.isArray(body.commitments) || body.commitments.length !== 2 || !body.commitments.every(item => assertHex(item, 32))) throw new Reject('Invalid private transfer.')
    return { functionName:'transfer', args:[...args,body.commitments], nullifier:body.nullifier.toLowerCase() }
  }
  if (body.action === 'unshield') {
    if (body.asset !== zeroAddress || !isAddress(body.to) || body.to === zeroAddress || typeof body.amount!=='string' || !/^[1-9]\d{0,38}$/.test(body.amount ?? '') || BigInt(body.amount) >= 2n**128n) throw new Reject('Invalid public test withdrawal.')
    return { functionName:'unshield', args:[...args,zeroAddress,getAddress(body.to),BigInt(body.amount)], nullifier:body.nullifier.toLowerCase() }
  }
  throw new Reject('Only test vault transfers and withdrawals are supported.')
}
async function limits() {
  const [balance, gasPrice] = await Promise.all([api.getBalance({ address: relayer, blockTag:'pending' }),api.getGasPrice()])
  return { lowBalance: balance < MIN_BALANCE || balance < gasPrice * MAX_GAS, gasHigh: gasPrice > MAX_FEE }
}
async function submit(call, digest) {
  const cached = confirmedOrSubmitted.get(call.nullifier)
  if (cached) {
    const receipt=await api.getTransactionReceipt({hash:cached.hash}).catch(()=>null)
    if (receipt?.status==='reverted') confirmedOrSubmitted.delete(call.nullifier)
    else {
      if (cached.digest !== digest) throw new Reject('That note already has a different submitted operation.', 'maybe_sent', 409)
      return cached.hash
    }
  }
  if (needsNonceReview) throw new Reject('A relay submission is awaiting operator review.', 'relay_paused', 503)
  if (active) throw new Reject('The test relay is busy. Try again shortly.', 'relay_busy', 429)
  active = true
  try {
    const readiness = await limits()
    if (readiness.lowBalance || readiness.gasHigh) throw new Reject('The test relay cannot sponsor gas right now.', 'relay_unavailable', 503)
    const { request } = await api.simulateContract({ address: pool, abi: funcs, functionName: call.functionName, args: call.args, account: relayer }).catch(() => {
      throw new Reject('The test vault did not accept this proof.', 'invalid_proof')
    })
    const gas = await api.estimateContractGas({ ...request, account: relayer })
    const fundedGas = gas + gas / 5n
    if (local) console.log('Estimated relay gas:', String(gas))
    if (fundedGas > MAX_GAS) throw new Reject('The operation exceeds the test relay gas limit.')
    const price = await api.getGasPrice()
    if (price > MAX_FEE) throw new Reject('The test relay gas limit was exceeded.', 'relay_unavailable', 503)
    let hash
    try { hash = await wallet.writeContract({ ...request, account, gas: fundedGas, gasPrice:price }) }
    catch { needsNonceReview = true; throw new Reject('Submission status is uncertain. Do not retry.', 'maybe_sent', 503) }
    confirmedOrSubmitted.set(call.nullifier, { digest, hash })
    if (confirmedOrSubmitted.size > 200) confirmedOrSubmitted.delete(confirmedOrSubmitted.keys().next().value)
    return hash
  } finally { active = false }
}
function checkRate(ip) {
  const now = Date.now()
  if (now - lastCall >= retryWindow) { lastCall = now; tally = 0; rate.clear() }
  const n = (rate.get(ip) ?? 0) + 1
  if (n > 8 || tally >= 40) throw new Reject('Test relay rate limit reached.', 'relay_busy', 429)
  tally++; rate.set(ip,n)
}
const server = createServer(async (req,res) => {
  const respond = (status, payload) => {
    res.writeHead(status, {'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'})
    res.end(JSON.stringify(payload))
  }
  const origin = req.headers.origin
  const permitted = typeof origin === 'string' && origins.has(origin)
  if (permitted) {
    res.setHeader('access-control-allow-origin', origin)
    res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS')
    res.setHeader('access-control-allow-headers', 'content-type')
    res.setHeader('vary','Origin')
  }
  try {
    if (req.url !== '/rpc') throw new Reject('Not found.', 'not_found', 404)
    if (!permitted && (origin || req.method !== 'GET')) throw new Reject('Origin not allowed.', 'rejected', 403)
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }
    // No request body or browser identifiers are written to logs.
    if (req.method === 'GET') {
      const s=await limits()
      return respond(200,{networks:[{chainId:ID,key:'elysium',enabled:!needsNonceReview,relayer,memo:false,...s}]})
    }
    if (req.method !== 'POST' || req.headers['content-type']?.split(';')[0] !== 'application/json') throw new Reject('Use JSON POST.')
    checkRate(req.socket.remoteAddress ?? 'unknown')
    let size = 0
    const chunks=[]
    for await (const chunk of req) {
      size += chunk.length
      if (size > MAX_BODY) throw new Reject('Request too large.','rejected',413)
      chunks.push(chunk)
    }
    let input
    try { input=JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw new Reject('Invalid JSON.') }
    const call = parse(input)
    const digest = keccak256(Buffer.from(JSON.stringify({functionName:call.functionName,args:call.args},(_,value)=>typeof value==='bigint'?value.toString():value)))
    respond(200,{ok:true,hash:await submit(call,digest)})
  } catch(error) {
    if (error instanceof Reject) respond(error.status,{ok:false,error:error.message,code:error.code})
    else respond(503,{ok:false,error:'Test relay check failed.',code:'relay_unavailable'})
  }
})
server.requestTimeout=45_000
server.headersTimeout=10_000
server.listen(port,local?'127.0.0.1':'0.0.0.0',()=>console.log('Elysium test relay listening'))
