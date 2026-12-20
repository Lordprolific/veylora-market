import { publicRpc } from '../src/lib/public-rpc.js'
import { createPublicClient, parseAbi, parseEventLogs, type Hex } from 'viem'
import { allowRequest, clientKey } from '../server/rate-limit.js'
import { sendJson, serviceClient } from '../server/supabase.js'
import { preview,pool } from '../server/preview-network.js'
type Request = { method?:string;query?:{after?:string;vault?:string};headers:Record<string,string|string[]|undefined>;body?:{hash?:Hex;ticket?:string} }
type Response = { status:(code:number)=>{json:(body:unknown)=>unknown};setHeader:(name:string,value:string)=>unknown }
const client=createPublicClient({transport:publicRpc('https://rpc.elysium.kinetiq.xyz', 7000)})
const abi=parseAbi(['event Transferred(bytes32 indexed nullifier, bytes32[2] newCommitments)'])
export default async function handler(req:Request,res:Response) {
  res.setHeader('Cache-Control','private, no-store')
  const fail=(n:number)=>sendJson(res,n,{error:'Invoice delivery unavailable.'})
  if(!preview() || (req.query?.vault!==undefined&&req.query.vault!=='usdc' && req.query.vault!=='veylora'))return fail(404)
  if(req.headers.authorization||req.headers.cookie)return fail(403)
  const asset=req.query?.vault==='veylora'?'VEYLORA':req.query?.vault==='usdc'?'USDC':'HYPE'
  const post=req.method==='POST'
  if(!allowRequest('mainnet-inbox:'+post+clientKey(req.headers),post?12:100))return fail(429)
  try {
    const db=serviceClient()
    const table='mainnet_preview_delivery'
    if(post){
      const {hash,ticket}=req.body??{}
      if(req.headers.origin!=='https://'+req.headers.host||typeof hash!=='string'||!/^0x[0-9a-f]{64}$/i.test(hash)||
        typeof ticket!=='string'||!/^gloam2t\.[A-Za-z0-9_-]{1550,6000}$/.test(ticket))return fail(400)
      const [chain,tx]=await Promise.all([client.getChainId(),client.getTransactionReceipt({hash})])
      if(chain!==99901||tx.status!=='success'||!parseEventLogs({abi,logs:tx.logs}).some(l=>l.address.toLowerCase()===pool))return fail(400)
      const saved=await db.from(table).upsert({asset,tx_hash:hash.toLowerCase(),ticket},{onConflict:'asset,tx_hash,digest',ignoreDuplicates:true})
      if(saved.error)return fail(503)
      return sendJson(res,200,{ok:true})
    }
    if(req.method!=='GET')return fail(405)
    const after=req.query?.after??'0'
    if(typeof after!=='string'||!/^\d{1,10}$/.test(after))return fail(400)
    const result=await db.from(table).select('id,tx_hash,ticket').eq('asset',asset).gt('id',Number(after)).order('id').limit(24)
    if(result.error)return fail(503)
    return sendJson(res,200,{pool,entries:result.data})
  }catch{return fail(503)}
}
