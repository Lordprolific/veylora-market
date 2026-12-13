/** Read-only verification. Never broadcasts a transaction or looks up a token by ticker. */
import { getAddress, formatUnits } from 'viem'
import { readFile, writeFile, rename } from 'node:fs/promises'
import { isVerifiedLaunch } from '../token/release-state.mjs'

const FACTORY = '0x38d3ef3a06d18fa3286fb5deafe611be725fcd15'
const LAUNCH = '0x4961817ce3ab7655aeb0a1693c07f08a5b793c56901461b33bb3753758244c6f'
const RPC = 'https://rpc.elysium.kinetiq.xyz'
const STATE = new URL('../token/verified-launch.json', import.meta.url)
const address = /^0x[0-9a-f]{40}$/i
const hash = /^0x[0-9a-f]{64}$/i
const quantity = /^0x[0-9a-f]+$/i

export async function verifyLaunch({ ca, tx, creator = '', market = '' }, rpc) {
  if (!address.test(ca) || !hash.test(tx) || (creator && !address.test(creator))) throw Error('Use the official full CA and launch transaction hash.')
  ca = getAddress(ca)
  if (BigInt(await rpc('eth_chainId', [])) !== 99901n) throw Error('Wrong chain.')
  const receipt = await rpc('eth_getTransactionReceipt', [tx])
  if (!receipt || receipt.status !== '0x1' || receipt.transactionHash?.toLowerCase() !== tx.toLowerCase()) throw Error('No successful matching launch receipt.')
  const block = await rpc('eth_getBlockByNumber', [receipt.blockNumber, false])
  if (!block || block.hash?.toLowerCase() !== receipt.blockHash?.toLowerCase()) throw Error('Receipt block is not canonical.')
  const logs = receipt.logs.filter(l => l.address?.toLowerCase() === FACTORY && !l.removed &&
    l.topics?.length === 4 && l.topics.every(x => hash.test(x)) && l.topics[0].toLowerCase() === LAUNCH &&
    l.topics[1].toLowerCase() === '0x'+'0'.repeat(24)+ca.slice(2).toLowerCase() &&
    (!creator || l.topics[2].toLowerCase() === '0x'+'0'.repeat(24)+creator.slice(2).toLowerCase()))
  if (logs.length !== 1) throw Error('The Montra factory did not emit exactly one launch for this contract.')
  const blockTag = receipt.blockNumber
  const [code, decimalsWord, supplyWord] = await Promise.all([
    rpc('eth_getCode', [ca, blockTag]),
    rpc('eth_call', [{ to: ca, data: '0x313ce567' }, blockTag]),
    rpc('eth_call', [{ to: ca, data: '0x18160ddd' }, blockTag]),
  ])
  if (!quantity.test(code) || !BigInt(code) || !hash.test(decimalsWord) || !hash.test(supplyWord)) throw Error('Token contract or ERC-20 reads could not be verified at the launch block.')
  const decimals = Number(BigInt(decimalsWord))
  if (decimals > 255) throw Error('Invalid token decimals.')
  const data = {
    chainId: 99901, token: ca, transaction: tx.toLowerCase(), poolId: logs[0].topics[3].toLowerCase(),
    totalSupply: formatUnits(BigInt(supplyWord), decimals), decimals, block: BigInt(blockTag).toString(), market,
  }
  if (!isVerifiedLaunch(data)) throw Error('Launch record is invalid or the market URL does not match the token.')
  return data
}

async function realRpc(method, params) {
  const res = await fetch(RPC, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({
    jsonrpc:'2.0', id:1, method, params,
  }), signal:AbortSignal.timeout(9000) })
  if (!res.ok) throw Error('Elysium RPC returned HTTP '+res.status+'.')
  const out = await res.json()
  if (out.error || !Object.hasOwn(out,'result')) throw Error('Elysium RPC could not verify '+method+'.')
  return out.result
}

if (process.argv[1]?.endsWith('/verify-official-token-launch.mjs')) {
  const [ca, tx, ...args] = process.argv.slice(2)
  try {
    const data = await verifyLaunch({ ca, tx,
      creator:args.find(x=>x.startsWith('--creator='))?.slice(10),
      market:args.find(x=>x.startsWith('--market='))?.slice(9),
    },realRpc)
    if (args.includes('--write')) {
      const existing = JSON.parse(await readFile(STATE,'utf8'))
      if (existing && (existing.token !== data.token || existing.transaction !== data.transaction)) throw Error('A different token is already pinned. Refusing to replace it.')
      const temp = new URL('./verified-launch.json.new', STATE)
      await writeFile(temp, JSON.stringify(data,null,2)+'\n', { flag:'wx' })
      await rename(temp, STATE)
    }
    console.log(JSON.stringify(data,null,2))
  } catch (error) { console.error(error.message); process.exitCode=1 }
}
