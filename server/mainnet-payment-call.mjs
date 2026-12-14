import { encodeFunctionData, getAddress, keccak256, parseAbi, zeroAddress } from 'viem'

export const mainnetChainId = 99901
export const mainnetPqMaxProofBytes = 256 * 1024
const address = /^0x[0-9a-f]{40}$/i
const quantity = /^0x[0-9a-f]+$/i
const word = /^0x[0-9a-f]{64}$/i
const hex = /^0x(?:[0-9a-f]{2})+$/i
const bytes32 = x => typeof x === 'string' && word.test(x)
const validAddress = x => typeof x === 'string' && address.test(x)
const same = (a,b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()
const uint = x => typeof x === 'bigint' && x > 0n && x < 2n ** 256n
const boundProof = x => typeof x === 'string' && x.length > 514 &&
  x.length <= 2 + 2 * mainnetPqMaxProofBytes && !x.toLowerCase().startsWith('0x535455425051') && hex.test(x)
const abi = parseAbi([
  'function shieldBound(address asset,uint256 amount,bytes32 commitment,bytes proof) payable',
  'function transfer(bytes proof,bytes32 root,bytes32 nullifier,bytes32[2] newCommitments)',
  'function unshield(bytes proof,bytes32 root,bytes32 nullifier,address asset,address to,uint256 amount)',
])
const kind = {shieldBound:'shield',transfer:'private_send',unshield:'unshield'}

/** A separate chain binding; do not infer any config from testnet or from an SDK default. */
export function bindMainnetVault(config) {
  if (!config || config.chainId !== mainnetChainId || config.proofSystem !== 'pq' ||
      !validAddress(config.pool) || same(config.pool,zeroAddress) ||
      !bytes32(config.runtimeCodeHash) || /^0x0+$/i.test(config.runtimeCodeHash) ||
      !uint(config.maxAmountWei) || config.asset !== 'HYPE') {
    throw new Error('Missing verified native HYPE mainnet vault configuration.')
  }
  return Object.freeze({
    chainId:mainnetChainId, pool:getAddress(config.pool), proofSystem:'pq',
    runtimeCodeHash:config.runtimeCodeHash.toLowerCase(), asset:zeroAddress,
    maxAmountWei:config.maxAmountWei,
  })
}

/** Unsigned calldata only. The caller must separately simulate and authorize it. */
export function mainnetPaymentCall(intent, config, expected) {
  const cfg = bindMainnetVault(config)
  const exec = intent?.exec
  if (!expected || !Object.hasOwn(kind, expected.fn) || expected.fn !== exec?.fn ||
      kind[exec.fn] !== intent.intent || intent.chainId !== cfg.chainId ||
      !same(exec.poolAddress,cfg.pool) || !Array.isArray(exec.args) ||
      !uint(expected.amount) || expected.amount > cfg.maxAmountWei ||
      intent.plan?.amountWei !== expected.amount || typeof exec.valueWei !== 'bigint') {
    throw new Error('Mainnet payment intent does not match the approved action.')
  }
  const args = exec.args
  let ok
  if (exec.fn === 'shieldBound') {
    ok = args.length === 4 && same(args[0],cfg.asset) && args[1] === expected.amount &&
      bytes32(args[2]) && same(args[2],expected.commitment) && boundProof(args[3]) &&
      exec.valueWei === expected.amount
  } else if (exec.fn === 'transfer') {
    // The transfer ABI does not expose the asset or the hidden amount. The local,
    // asset-bound note/worker must supply the expected nullifier and commitments.
    ok = args.length === 4 && boundProof(args[0]) && bytes32(args[1]) && bytes32(args[2]) &&
      same(args[2],expected.nullifier) && Array.isArray(args[3]) && args[3].length === 2 &&
      args[3].every(bytes32) && expected.commitments?.length === 2 &&
      args[3].every((x,i)=>same(x,expected.commitments[i])) && exec.valueWei === 0n
  } else {
    ok = args.length === 6 && boundProof(args[0]) && bytes32(args[1]) && bytes32(args[2]) &&
      same(args[2],expected.nullifier) && same(args[3],cfg.asset) &&
      validAddress(args[4]) && !same(args[4],zeroAddress) && same(args[4],expected.recipient) &&
      args[5] === expected.amount && exec.valueWei === 0n
  }
  if (!ok) throw new Error('Mainnet call, proof, or recipient did not match.')
  return Object.freeze({chainId:mainnetChainId, to:cfg.pool, value:exec.valueWei, data:encodeFunctionData({abi,functionName:exec.fn,args})})
}

/** Verify the independent RPC and pinned deployment with read-only calls. */
export async function verifyMainnetPaymentTarget(config,rpc) {
  const cfg = bindMainnetVault(config)
  if (await rpc('eth_chainId',[]) !== '0x1863d') throw Error('Unexpected Elysium payment chain.')
  const block = await rpc('eth_blockNumber',[])
  if (typeof block !== 'string' || !quantity.test(block) || BigInt(block) === 0n) throw Error('Mainnet block unavailable.')
  const code = await rpc('eth_getCode',[cfg.pool,block])
  if (typeof code !== 'string' || !hex.test(code) || keccak256(code) !== cfg.runtimeCodeHash) {
    throw Error('Mainnet vault bytecode mismatch.')
  }
  return {chainId:mainnetChainId, pool:cfg.pool, block}
}
