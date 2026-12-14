import { decodeEventLog, decodeFunctionData, encodeFunctionData, keccak256, parseAbi, zeroAddress } from 'viem'
import { createHash, timingSafeEqual } from 'node:crypto'
import { mainnetPqMaxProofBytes } from './mainnet-payment-call.mjs'

const abi = parseAbi([
  'function transfer(bytes proof,bytes32 root,bytes32 nullifier,bytes32[2] newCommitments)',
  'function unshield(bytes proof,bytes32 root,bytes32 nullifier,address asset,address to,uint256 amount)',
  'event Transferred(bytes32 indexed nullifier,bytes32[2] newCommitments)',
  'event Unshielded(bytes32 indexed nullifier,address indexed asset,address indexed to,uint256 amount)',
])
const word = /^0x[0-9a-f]{64}$/i
const eq = (a,b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()
export const requestSizeCap = 2 * mainnetPqMaxProofBytes + 8192
export class PreviewRelayError extends Error {
  constructor(code,message) { super(message); this.status=code }
}
const reject = (code,message) => { throw new PreviewRelayError(code,message) }

export function previewAccess(auth, hash) {
  if (typeof auth !== 'string' || typeof hash !== 'string' ||
      !/^Bearer [a-zA-Z0-9_-]{43}$/.test(auth) || !/^[0-9a-f]{64}$/i.test(hash)) return false
  return timingSafeEqual(createHash('sha256').update(auth.slice(7)).digest(),Buffer.from(hash,'hex'))
}
const positive = (v, digits) => typeof v === 'string' && RegExp('^[1-9][0-9]{0,' + (digits-1) + '}$').test(v)
export function parsePermit(raw, now = Date.now()) {
  if (typeof raw !== 'string' || raw.length > 2048) return null
  try {
    const p=JSON.parse(raw)
    if (p.chainId!==99901 || !word.test(p.digest) || !Number.isSafeInteger(p.nonce) || p.nonce<0 ||
        !positive(p.gas,8) || !positive(p.gasPrice,13) || !positive(p.maxFee,17) ||
        !Number.isSafeInteger(p.expiresAt) || p.expiresAt<=now || p.expiresAt>now+3600000) return null
    const gas=BigInt(p.gas),gasPrice=BigInt(p.gasPrice),maxFee=BigInt(p.maxFee)
    if (gas*gasPrice>maxFee || maxFee>10000000000000000n) return null
    return {digest:p.digest,nonce:p.nonce,gas,gasPrice,maxFee}
  } catch { return null }
}

export function decodeRelayCall(body) {
  if (!body || typeof body !== 'object' || Object.keys(body).length !== 2 || body.chainId !== 99901 ||
      typeof body.data !== 'string' || body.data.length>requestSizeCap || !/^0x(?:[0-9a-f]{2})+$/i.test(body.data)) {
    return reject(400,'Invalid mainnet relay request.')
  }
  try {
    const data=body.data.toLowerCase()
    const {functionName,args}=decodeFunctionData({abi,data})
    if (!eq(encodeFunctionData({abi,functionName,args}),data)) return reject(400,'Non-canonical vault call.')
    const [proof,root,nullifier]=args
    if (proof.length<=514 || proof.length>2+2*mainnetPqMaxProofBytes ||
        proof.startsWith('0x535455425051') || !word.test(root) || !word.test(nullifier)) return reject(400,'Invalid mainnet proof.')
    if (functionName==='unshield') {
      const [,,,asset,recipient,amount]=args
      if (!eq(asset,zeroAddress) || eq(recipient,zeroAddress) || amount<=0n || amount>100000000000000000n) return reject(400,'Invalid preview withdrawal.')
    }
    return {data,digest:keccak256(data),functionName,args}
  } catch (e) {
    if(e instanceof PreviewRelayError)throw e
    return reject(400,'Unknown or invalid vault call.')
  }
}
async function receiptFor(client,hash) {
  try { return await client.getTransactionReceipt({hash}) }
  catch (e) { if(e?.name==='TransactionReceiptNotFoundError')return null;throw e }
}
function matchesEvent(call,log) {
  try {
    const {eventName,args}=decodeEventLog({abi,data:log.data,topics:log.topics})
    if (!eq(args.nullifier,call.args[2])) return false
    return call.functionName==='transfer'
      ? eventName==='Transferred' && args.newCommitments.every((c,i)=>eq(c,call.args[3][i]))
      : eventName==='Unshielded' && eq(args.asset,call.args[3]) && eq(args.to,call.args[4]) && args.amount===call.args[5]
  } catch { return false }
}

/** A permit pins the exact operation, nonce and gas. Replays derive one identical tx. */
export async function submitApprovedPreviewCall({client,account,pool,call,permit}) {
  if (!permit || !eq(call.digest,permit.digest)) return reject(403,'This exact transaction was not approved for Preview.')
  const tx={chainId:99901,type:'legacy',nonce:permit.nonce,gas:permit.gas,gasPrice:permit.gasPrice,to:pool,value:0n,data:call.data}
  // Preflight ran in the hosted handler: wallet binding, chain ID and bytecode.
  const signed=await account.signTransaction(tx)
  const hash=keccak256(signed)
  const prior=await receiptFor(client,hash)
  if(prior) {
    if(prior.status!=='success') return {hash,state:'reverted'}
    const canonical=await client.getBlock({blockNumber:prior.blockNumber})
    if (!eq(prior.blockHash,canonical.hash) || !prior.logs.some(log=>eq(log.address,pool)&&matchesEvent(call,log))) {
      return {hash,state:'unverified'}
    }
    // Unshielded.amount is gross. This is not net amount received.
    return {hash,state:'confirmed',block:prior.blockNumber.toString(),operation:call.functionName}
  }
  const pending=await client.getTransaction({hash}).catch(e=>{if(e?.name==='TransactionNotFoundError')return null;throw e})
  if(pending)return {hash,state:'pending'}
  const [nonce,balance,currentGasPrice,estimated]=await Promise.all([
    client.getTransactionCount({address:account.address,blockTag:'pending'}),
    client.getBalance({address:account.address,blockTag:'pending'}),
    client.getGasPrice(),
    client.estimateGas({account:account.address,to:pool,data:call.data,value:0n}),
  ])
  if(nonce!==permit.nonce)return reject(409,'The relay nonce changed; reconcile before trying again.')
  if(currentGasPrice>permit.gasPrice || estimated>permit.gas)return reject(409,'The reviewed gas limit no longer covers this operation.')
  if(balance<permit.gas*permit.gasPrice)return reject(409,'The Preview signer has insufficient gas.')
  await client.call({account:account.address,to:pool,data:call.data,value:0n,gas:permit.gas})
  try {
    const returned=await client.sendRawTransaction({serializedTransaction:signed})
    return {hash,state:eq(returned,hash)?'submitted':'unverified'}
  } catch {
    // Never prepare a different transaction automatically, even after timeout.
    return {hash,state:'unknown'}
  }
}
