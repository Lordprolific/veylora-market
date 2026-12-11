import { selectTestnetVaultEnv } from '../server/testnet-vault-request.js'
import { createHmac, randomUUID } from 'node:crypto'
import {
  createPublicClient, defineChain, encodeFunctionData, getAddress, http, isAddress, keccak256, parseAbi, parseEther, parseGwei, stringToHex, zeroAddress,
  type Address, type Hex,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { hostedTestnetVaultAsset } from '../server/testnet-vault-asset.js'
import { vaultPaymentAssets, type VaultPaymentAsset } from '../src/lib/vault-payment-assets.js'
import { allowRequest, clientKey } from '../server/rate-limit.js'
import { verifyRelayPass } from '../src/lib/hype-relay-pass.js'
import { relayPassKey, relayPassEnabled } from '../server/hype-relay-pass-config.js'
import { openRelayEnvelope } from '../server/hype-relay-key.js'
import { authenticatedUser, bearerToken, sendJson, serviceClient, SupabaseRequestError } from '../server/supabase.js'

type Request = { method?: string; body?: unknown; query?: { vault?: string | string[] }; headers?: Record<string,string|string[]|undefined> }
type Response = { status:(code:number)=>{json:(body:unknown)=>unknown};setHeader?:(name:string,value:string)=>unknown }
const CHAIN_ID=99801
const MAX_BODY=6144
const MAX_GAS=2_500_000n
const MAX_PRICE=parseGwei('0.2')
const FLOOR=parseEther('0.001')
const DEFAULT_RPC='https://elysium-testnet-rpc.hypedexer.com'
const funcs=parseAbi([
  'function transfer(bytes proof,bytes32 root,bytes32 nullifier,bytes32[2] newCommitments)',
  'function unshield(bytes proof,bytes32 root,bytes32 nullifier,address asset,address to,uint256 amount)',
])
type Transfer = {functionName:'transfer';args:readonly [Hex,Hex,Hex,readonly [Hex,Hex]];nullifier:Hex;delivery?:string}
type Unshield = {functionName:'unshield';args:readonly [Hex,Hex,Hex,Address,Address,bigint];nullifier:Hex}
type Parsed = Transfer | Unshield
type Database=ReturnType<typeof serviceClient>
type LaneResult={state:string;hash?:string;nonce?:number}

class Reject extends Error { constructor(message:string,readonly code:string,readonly status:number) { super(message) } }
const rejected = (msg:string,status=400)=>new Reject(msg,'rejected',status)
const hex=(s:unknown,bytes:number):s is Hex=>typeof s==='string'&&new RegExp('^0x[0-9a-fA-F]{'+bytes*2+'}$').test(s)
const header=(r:Request,name:string)=>{const h=r.headers?.[name];return typeof h==='string'?h:undefined}
const object=(i:unknown):i is Record<string,unknown>=>!!i&&typeof i==='object'&&!Array.isArray(i)
const sameOrigin=(req:Request)=>{try{const o=header(req,'origin'),h=header(req,'host');if(!o||!h)return false;const u=new URL(o);return u.origin===o&&u.protocol==='https:'&&u.host.toLowerCase()===h.toLowerCase()}catch{return false}}
const missing=()=>new Reject('The testnet relay is unavailable.','relay_unavailable',503)
const uncertain=()=>new Reject('Submission status is uncertain. Do not retry until the hash is verified.','maybe_sent',503)
export function permitsRelayWallet(environment:string|undefined,previewAllowlist:string|undefined,address:unknown){
  if(typeof address!=='string'||!isAddress(address))return false
  if(environment==='production')return true
  const allowed=previewAllowlist?.split(',').map(entry=>entry.trim().toLowerCase())??[]
  return allowed.some(entry=>isAddress(entry)&&entry===address.toLowerCase())
}

export function parseRelayPayload(raw:unknown,symbol:VaultPaymentAsset='HYPE'):Parsed {
  const asset=vaultPaymentAssets[symbol]
  if(!object(raw)||JSON.stringify(raw).length>MAX_BODY||raw.chainId!==CHAIN_ID||!hex(raw.proof,256)||!hex(raw.root,32)||!hex(raw.nullifier,32))throw rejected('Invalid test relay request.')
  const normalized=[raw.proof.toLowerCase(),raw.root.toLowerCase(),raw.nullifier.toLowerCase()] as [Hex,Hex,Hex]
  if(raw.action==='transfer'||raw.action==='invoice'){
    if(raw.action==='invoice' && (typeof raw.delivery!=='string'||raw.delivery.length<80||raw.delivery.length>2200||!/^gloam2t\.[A-Za-z0-9_.-]+$/.test(raw.delivery))) {
      throw rejected('Invalid encrypted invoice delivery.')
    }
    if(!Array.isArray(raw.commitments)||raw.commitments.length!==2||!hex(raw.commitments[0],32)||!hex(raw.commitments[1],32))throw rejected('Invalid private transfer.')
    const outputs=raw.commitments.map((v:Hex)=>v.toLowerCase()) as [Hex,Hex]
    return {functionName:'transfer',args:[...normalized,outputs],nullifier:normalized[2],...(raw.action==='invoice'?{delivery:raw.delivery as string}:{})}
  }
  if(raw.action==='unshield'){
    if(typeof raw.asset!=='string'||raw.asset.toLowerCase()!==asset.address||typeof raw.to!=='string'||!isAddress(raw.to)||getAddress(raw.to)===zeroAddress||typeof raw.amount!=='string'||!/^[1-9][0-9]{0,17}$/.test(raw.amount))throw rejected('Invalid public withdrawal.')
    const amount=BigInt(raw.amount)
    if(amount>asset.maxInvoice)throw rejected('Withdrawal exceeds the test ' + symbol + ' cap.')
    return {functionName:'unshield',args:[...normalized,asset.address,getAddress(raw.to),amount],nullifier:normalized[2]}
  }
  throw rejected('Only test ' + symbol + ' transfers and withdrawals are supported.')
}

function config(env: NodeJS.ProcessEnv){
  const pool=env.HYPE_VAULT_ADDRESS
  const codeHash=env.HYPE_VAULT_CODE_HASH
  const expected=env.HYPE_EXPECTED_RELAY
  const box=env.HYPE_TESTNET_RELAY_ENVELOPE
  if(!pool||!isAddress(pool)||getAddress(pool)===zeroAddress||!expected||!isAddress(expected)||getAddress(expected)===zeroAddress||!hex(codeHash,32)||!box)throw missing()
  const binding=`99801:${pool.toLowerCase()}:${expected.toLowerCase()}`
  const account=privateKeyToAccount(openRelayEnvelope(box,binding,env.HYPE_RELAY_WRAPPING_SECRET ?? ''))
  if(account.address.toLowerCase()!==expected.toLowerCase())throw missing()
  const endpoint=new URL(env.HYPE_TESTNET_RPC_URL||DEFAULT_RPC)
  if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.hash)throw missing()
  const chain=defineChain({id:CHAIN_ID,name:'Elysium Testnet',testnet:true,nativeCurrency:{name:'Test HYPE',symbol:'HYPE',decimals:18},rpcUrls:{default:{http:[endpoint.href]}}})
  // Signed sends use a separate transport and are NEVER retried.
  const read=createPublicClient({chain,transport:http(endpoint.href,{timeout:8_000,retryCount:0})})
  const submit=createPublicClient({chain,transport:http(endpoint.href,{timeout:10_000,retryCount:0})})
  return {account,pool:getAddress(pool),codeHash,relayer:account.address.toLowerCase(),read,submit}
}
type Config=ReturnType<typeof config>
async function readTwice<T>(fn:()=>Promise<T>){try{return await fn()}catch{return fn()}}
async function access<T>(db:Database,name:string,args:Record<string,unknown>):Promise<T>{
  const r=await db.rpc(name,args)
  if(r.error)throw missing()
  return r.data as T
}
async function assertPool(c:Config){
  const [chain,code]=await readTwice(()=>Promise.all([c.read.getChainId(),c.read.getCode({address:c.pool})]))
  if(chain!==CHAIN_ID||!code||code==='0x'||keccak256(code).toLowerCase()!==c.codeHash.toLowerCase())throw missing()
}
async function balanceCheck(c:Config){
  const [balance,quote,latest]=await readTwice(()=>Promise.all([
    c.read.getBalance({address:c.account.address,blockTag:'pending'}),
    c.read.getGasPrice(),
    c.read.getBlock({blockTag:'latest'}),
  ]))
  const base=latest.baseFeePerGas??0n
  const fee=base>quote?base:quote
  const price=fee+fee/5n
  // Preserve enough for another full relay operation after this one.
  const lowBalance=balance<FLOOR+price*MAX_GAS
  return {balance,price,lowBalance,gasHigh:price>MAX_PRICE||price===0n}
}
async function lane(db:Database,c:Config){
  const r=await access<LaneResult>(db,'hype_relay_v1_status',{p_relayer:c.relayer,p_pool:c.pool.toLowerCase()})
  if(r.state!=='prepared'||!hex(r.hash,32))return r
  const hash=r.hash
  const receipt=await c.read.getTransactionReceipt({hash}).catch(()=>null)
  if(!receipt)return r
  if(receipt.transactionHash.toLowerCase()!==hash.toLowerCase()||receipt.from.toLowerCase()!==c.relayer||receipt.to?.toLowerCase()!==c.pool.toLowerCase())throw uncertain()
  if(await c.read.getBlockNumber({cacheTime:0})<receipt.blockNumber+1n)return r
  await access(db,'hype_relay_v1_finish',{p_relayer:c.relayer,p_hash:hash,p_success:receipt.status==='success'})
  return access<LaneResult>(db,'hype_relay_v1_status',{p_relayer:c.relayer,p_pool:c.pool.toLowerCase()})
}

export default async function handler(req:Request,res:Response){
  res.setHeader?.('Cache-Control','no-store')
  res.setHeader?.('X-Content-Type-Options','nosniff')
  const env = selectTestnetVaultEnv(req.query?.vault)
  if (!env) return sendJson(res, 404, { error: 'This testnet Vault route is not enabled.' })
  if(env.HYPE_RELAY_FUNCTION_ENABLED!=='true')return sendJson(res,503,{ok:false,code:'relay_unavailable',error:'Test HYPE relay is not enabled.'})
  if(req.method!=='GET'&&req.method!=='POST')return sendJson(res,405,{ok:false,code:'rejected',error:'Use GET or POST.'})
  if(!allowRequest('hype-relay:'+req.method+':'+clientKey(req.headers),req.method==='GET'?45:20))return sendJson(res,429,{ok:false,code:'relay_busy',error:'Too many relay requests.'})
  const token=bearerToken(req.headers)
  const passMode=relayPassEnabled(env)
  if(passMode&&(header(req,'authorization')!==undefined||header(req,'cookie')!==undefined))return sendJson(res,400,{ok:false,code:'rejected',error:'Relay requests must not include session credentials.'})
  if(!passMode&&!token)return sendJson(res,401,{ok:false,code:'rejected',error:'Verify your test wallet before using the relay.'})
  if(req.method==='POST'&&(!sameOrigin(req)||header(req,'content-type')?.split(';')[0]!=='application/json'||Number(header(req,'content-length')??0)>MAX_BODY)){
    return sendJson(res,403,{ok:false,code:'rejected',error:'Relay submissions require a same-origin HTTPS request.'})
  }
  let prepared=false
  let preparationStarted=false
  let preparedHash:Hex|undefined
  let active:{db:Database;relayer:string;id:string}|undefined
  try{
    let symbol:VaultPaymentAsset
    try{symbol=hostedTestnetVaultAsset(env)}catch{throw missing()}
    const call=req.method==='POST'?parseRelayPayload(req.body,symbol):null
    const delivery=call?.functionName==='transfer'?call.delivery:undefined
    if(delivery&&!passMode)throw missing()
    if (env.TESTNET_VAULT_NAMESPACE === 'usdc' && !passMode) throw missing()
    const pass=passMode&&call?(req.body as Record<string,unknown>).pass:null
    if(passMode&&call&&!object(pass))throw rejected('A one-time relay pass is required.',401)
    const db=serviceClient()
    let actor:string|undefined
    if(!passMode){
      const user=await authenticatedUser(db,token!)
      const linked=await db.from('elysium_identities').select('identity_address').eq('user_id',user.id).maybeSingle()
      if(linked.error||!linked.data)return sendJson(res,401,{ok:false,code:'rejected',error:'Verify your Elysium Testnet wallet before using the relay.'})
      if(!permitsRelayWallet(env.VERCEL_ENV,env.HYPE_RELAY_PREVIEW_WALLETS,linked.data.identity_address)){
        return sendJson(res,403,{ok:false,code:'rejected',error:'This wallet is not part of the test relay preview.'})
      }
      actor=createHmac('sha256',env.SUPABASE_SERVICE_ROLE_KEY!).update(`veylora-testnet-relay-rate-v1:${new Date().toISOString().slice(0,10)}:${user.id}`).digest('hex')
    }
    const c=config(env)
    let passId:string|undefined
    if(object(pass)){
      const key=await relayPassKey(c.pool,'public',env)
      try{passId=await verifyRelayPass(key,c.pool.toLowerCase(),{message:pass.message,signature:pass.signature})}
      catch{throw rejected('Invalid relay pass.',401)}
    }
    await assertPool(c)
    const status=await lane(db,c)
    if(!call){
      const {lowBalance,gasHigh}=await balanceCheck(c)
      return sendJson(res,200,{networks:[{chainId:CHAIN_ID,key:'elysium',relayer:c.account.address,enabled:status.state==='ready',memo:false,lowBalance,gasHigh,...(symbol==='USDC'?{asset:symbol,pool:c.pool.toLowerCase()}:{})}]})
    }
    const id=randomUUID()
    const data=call.functionName==='transfer'
      ?encodeFunctionData({abi:funcs,functionName:call.functionName,args:call.args})
      :encodeFunctionData({abi:funcs,functionName:call.functionName,args:call.args})
    const job=await access<LaneResult>(db,passMode?'hype_relay_pass_take_on_demand':'hype_relay_v1_take',{
      p_relayer:c.relayer,p_pool:c.pool.toLowerCase(),p_nullifier:call.nullifier,p_digest:delivery?keccak256(stringToHex(data+':'+delivery)):keccak256(data),...(passMode?{p_pass:passId}:{p_actor:actor}),p_id:id,
    })
    if(job.state==='replay'&&hex(job.hash,32))return sendJson(res,200,{ok:true,hash:job.hash})
    if(job.state==='pass_spent')throw rejected('This one-time relay pass has already been used.',409)
    if(job.state==='conflict')throw new Reject('That note has another submitted operation.','maybe_sent',409)
    if(job.state==='rate'||job.state==='busy')throw new Reject('The test relay limit was reached. Try again later.','relay_busy',429)
    if(job.state!=='leased')throw new Reject('The test relay is awaiting reconciliation.','relay_paused',503)
    active={db,relayer:c.relayer,id}
    const {balance,price,lowBalance,gasHigh}=await balanceCheck(c)
    if(lowBalance||gasHigh)throw missing()
    // Estimate is also the on-chain simulation. The signer can only relay the proved call above.
    const est=await readTwice(()=>c.read.estimateGas({account:c.account.address,to:c.pool,data,gasPrice:price})).catch(()=>null)
    if(!est)throw new Reject('The vault could not verify this operation or estimate its gas.','invalid_proof',400)
    const gas=est+est/5n
    if(gas>MAX_GAS||gas*price>balance-FLOOR)throw missing()
    const [nonce,confirmedNonce,submitChain]=await readTwice(()=>Promise.all([
      c.read.getTransactionCount({address:c.account.address,blockTag:'pending'}),
      c.read.getTransactionCount({address:c.account.address,blockTag:'latest'}),
      c.submit.getChainId(),
    ]))
    if(nonce!==confirmedNonce||submitChain!==CHAIN_ID)throw missing()
    const raw=await c.account.signTransaction({chainId:CHAIN_ID,type:'legacy',to:c.pool,data,nonce,gas,gasPrice:price,value:0n})
    const hash=keccak256(raw)
    // Make the sealed note durable before the transaction can be broadcast.
    // The recipient still ignores it unless the exact pool transaction settles.
    if(delivery) {
      const result=await db.from('hype_testnet_invoice_delivery')
        .upsert({pool:c.pool.toLowerCase(), tx_hash:hash, ticket:delivery}, {onConflict:'pool,tx_hash',ignoreDuplicates:true})
      if(result.error)throw missing()
    }
    preparationStarted=true
    const ok=await access<boolean>(db,passMode?'hype_relay_pass_prepare_on_demand':'hype_relay_v1_prepare',{p_relayer:c.relayer,p_id:id,p_hash:hash,p_nonce:nonce,p_fee_wei:(gas*price).toString()})
    if(!ok){preparationStarted=false;throw missing()}
    prepared=true
    preparedHash=hash
    const accepted=await c.submit.sendRawTransaction({serializedTransaction:raw})
    if(accepted.toLowerCase()!==hash)throw uncertain()
    return sendJson(res,200,{ok:true,hash})
  }catch(err){
    // A durable signed hash is safe to return even if the transport result is
    // unknown. The browser records it before verifying the independent receipt.
    if(preparedHash)return sendJson(res,202,{ok:true,hash:preparedHash,pending:true})
    if(active&&!preparationStarted){
      await access(active.db,'hype_relay_v1_release',{p_relayer:active.relayer,p_id:active.id}).catch(()=>undefined)
    }
    const failure=prepared||preparationStarted?uncertain():err instanceof Reject?err:err instanceof SupabaseRequestError?rejected('Verify your Elysium Testnet wallet before using the relay.',401):missing()
    // No body, account identifier, proofs, headers, or key material in logs.
    console.warn('Elysium test relay request ended',{status:failure.status,code:failure.code})
    return sendJson(res,failure.status,{ok:false,error:failure.message,code:failure.code})
  }
}
