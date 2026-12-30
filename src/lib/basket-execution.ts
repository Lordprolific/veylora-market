import { decodeFunctionResult, encodeFunctionData, parseAbi, toHex } from 'viem'
declare const __BASKET_SANDBOX__: string
declare const __BASKET_PRICING__: string
const helper='0x0000000000000000000000000000000000012a93'
export const sandbox = !!__BASKET_SANDBOX__
const abi = parseAbi(['function demo(uint256[3] amounts,uint256 bps,uint256 topup) returns(uint256[4] initial,uint256[4] finalValues,uint256 shares,uint256 receipt,uint256 units,bool moved)'])
const account = '0x0000000000000000000000000000000000012a90'
const endpoint = 'https://rpc.hyperliquid.xyz/evm'
const max = 10_000_000_000n
export async function execute(amounts: bigint[], bps:number, inflow:bigint, signal:AbortSignal) {
  const [a,b,c] = amounts
  if (!sandbox || amounts.length!==4 || amounts.some(x=>x<0n) || inflow<0n || !(a+b+c) ||
      a+b+c+inflow>max || !Number.isInteger(bps) || bps<100 || bps>2000) throw Error('Invalid basket or preview limit.')
  let id = 0
  async function read(method:string,params:unknown[]): Promise<any> {
    const request = {jsonrpc:'2.0',id:++id,method,params}
    const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request),
      signal,credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error'})
    if(!r.ok)throw Error('Network unavailable')
    const msg=await r.json()
    if(msg.id===request.id && msg.error?.code===-32603 && /^invalid block height:/i.test(msg.error.message) &&
       method==='eth_getBlockByNumber' && params[0]==='latest') {
      const height=await read('eth_blockNumber',[])
      if(typeof height!=='string'||!/^0x[\da-f]+$/i.test(height)||BigInt(height)<6n)throw Error('Invalid height')
      const recent=toHex(BigInt(height)-5n)
      const block=await read(method,[recent,false])
      if(block.number!==recent)throw Error('Unexpected block')
      return block
    }
    if(msg.id!==request.id||msg.error||msg.result==null)throw Error('Cannot verify full execution')
    return msg.result
  }
  const [chain,block]=await Promise.all([read('eth_chainId',[]),read('eth_getBlockByNumber',['latest',false])])
  if(chain!=='0x3e7'||!/^0x[\da-f]+$/i.test(block.number)||!/^0x[\da-f]+$/i.test(block.timestamp)||
    Math.abs(Date.now()/1000-Number(block.timestamp))>180)throw Error('Stale network data')
  const data=encodeFunctionData({abi,functionName:'demo',args:[[a,b,c],BigInt(bps),inflow]})
  const encoded=await read('eth_call',[{to:account,from:'0x0000000000000000000000000000000000012a91',data},block.number,
    {[helper]:{code:__BASKET_PRICING__},[account]:{code:__BASKET_SANDBOX__,stateDiff:{[toHex(0,{size:32})]:toHex(BigInt(helper),{size:32})},balance:toHex(10_000n*10n**18n)}}])
  const [initial,final,shares,receipt,units,moved]=decodeFunctionResult({abi,functionName:'demo',data:encoded})
  if(!!shares!==!!a||!!receipt!==!!b||!!units!==!!c||(!inflow && moved))throw Error('Incomplete receipt')
  return {initial,final,shares,receipt,units,moved,block:BigInt(block.number).toString(),inflow}
}
