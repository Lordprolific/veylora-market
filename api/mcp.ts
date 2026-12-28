import {allowRequest,clientKey} from '../server/rate-limit.js'
import {parseVaultPaymentAmount} from '../src/lib/vault-payment-assets.js'
import {released,productionSeries} from '../src/lib/vault-series.js'
import {formatUnits,keccak256,toHex} from 'viem'

const site='https://veyloramarket.xyz'
const versions=['2025-11-25','2025-06-18','2025-03-26']
const actions=['swap','stake','lend','borrow','pay','invoice','payroll','giveaway','receive','funds']
const side={type:'string',enum:['HYPE','USDC']}
function tool(name:string,description:string,properties:Record<string,unknown>,required:string[]){
  return {name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},
    annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:name!=='vault_link'}}
}
export const tools=[
  tool('swap_quote','Price one HYPE or USDC entry on Elysium. The amount goes to the quote service. Requote in the Vault before spending.',
    {from:side,amount:{type:'string',maxLength:28,description:'Positive decimal, e.g. 0.01'}},['from','amount']),
  tool('market_snapshot','Check Kinetiq staking supply or Morpho USDC lending and borrowing liquidity and variable APR on HyperEVM.',
    {market:{type:'string',enum:['stake','lend','borrow']}},['market']),
  tool('vault_link','Open the official VeyLora screen for manual review. No wallet, recipient or amount is attached.',
    {action:{type:'string',enum:actions},asset:side},['action'])
]
const invalid=()=>{throw Error('invalid')}
const plain=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)
const enabled=(action:string)=>released(action,false,process.env.VITE_VAULT_SERIES??productionSeries)
export async function run(name:string,a:Record<string,unknown>){
  const spec=tools.find(t=>t.name===name)
  if(!spec||!plain(a)||Object.keys(a).some(k=>!Object.prototype.hasOwnProperty.call(spec.inputSchema.properties,k))||
     spec.inputSchema.required.some(k=>typeof a[k]!=='string'))return invalid()
  const action=name==='swap_quote'?'swap':name==='vault_link'?a.action:a.market
  if(typeof action!=='string'||!actions.includes(action)||!enabled(action))return invalid()
  const asset=(name==='swap_quote'?a.from:a.asset)??(action==='lend'?'USDC':'HYPE')
  if(asset!=='USDC'&&asset!=='HYPE')return invalid()
  const review=site+(asset==='USDC'?'/usdc':'')+'/vault#vault-'+action
  if(name==='vault_link')return {action,asset,review,submitted:false,notice:'The owner must check details and approve in VeyLora.'}
  if(name==='swap_quote'){
    if(typeof a.amount!=='string'||a.amount.length>28)return invalid()
    let value
    try{value=parseVaultPaymentAmount(a.amount,asset).canonical}catch{return invalid()}
    const {priceEntry,displayUnits,opposite}=await import('../src/lib/private-swap.js')
    const q=await priceEntry(asset,value)
    return {from:asset,input:value,to:opposite(asset),minimumOutput:displayUnits(q.plan.amountOut,opposite(asset)),
      feeBps:q.feeBps,impactBps:q.plan.impactBps,quotedAt:new Date(q.quotedAt).toISOString(),
      expires:new Date(q.quotedAt+30000).toISOString(),review,submitted:false,
      notice:'Estimate only. Requote a whole entry in the Vault. Amounts and timing are public.'}
  }
  if(!['stake','lend','borrow'].includes(action))return invalid()
  const {market}=await import('../src/lib/hyper-market.js')
  const m=await market(action==='stake')
  const common={chain:'HyperEVM',block:String(m.blockNumber),checkedAt:new Date().toISOString(),review,
    notice:'Separate wallet required. Positions and bridge transfers are public. Rates vary. Collateral can be liquidated.'}
  if(action==='stake')return {...common,provider:'Kinetiq',kHypeSupply:formatUnits(m.total,18)}
  return {...common,provider:'Morpho Blue',market:'kHYPE / USDC',availableUSDC:formatUnits(m.p.room,6),
    supplyAprPercent:formatUnits(m.supplyApr,2),borrowAprPercent:formatUnits(m.apr,2),
    kHypeOracleUsd:m.p.price?formatUnits(m.p.price,24):null}
}
const triggerTool={
  name:'run_approved_payments',description:'Trigger one preauthorised mainnet payment run. Use only on explicit user request. This can spend real funds. Do not retry or infer settlement.',
  inputSchema:{type:'object',properties:{trigger:{type:'string',pattern:'^vr1_[a-f0-9]{64}$'}},required:['trigger'],additionalProperties:false},
  annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:true}
}
async function signal(a:Record<string,unknown>){
  const trigger=a.trigger
  if(Object.keys(a).length!==1||typeof trigger!=='string'||!/^vr1_[0-9a-f]{64}$/.test(trigger))return invalid()
  const url=process.env.VITE_SUPABASE_URL,key=process.env.VITE_SUPABASE_ANON_KEY
  if(!key||!url||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url))throw Error('Unavailable')
  const response=await fetch(url+'/realtime/v1/api/broadcast',{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},
    redirect:'error',signal:AbortSignal.timeout(6000),
    body:JSON.stringify({messages:[{topic:'vr-'+keccak256(toHex(trigger)).slice(2),event:'run',payload:{trigger}}]})})
  if(!response.ok)throw Error('Unknown delivery')
  return {status:'Signal sent. Receipt and execution are unknown. Check the open Vault. Never retry automatically.'}
}
type Req={query?:{execution?:unknown};headers:Record<string,string|string[]|undefined>;method?:string;body?:unknown}
type Res={setHeader:(k:string,v:string)=>void;status:(n:number)=>{json:(body:unknown)=>unknown;end:()=>unknown}}
export default async function handler(req:Req,res:Res){
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  const h=req.headers
  if(h.origin!==undefined&&h.origin!==site&&h.origin!=='https://www.veyloramarket.xyz'&&
    !(process.env.VERCEL_URL&&h.origin==='https://'+process.env.VERCEL_URL))return res.status(403).end()
  if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).end()}
  if(!/^application\/json(?:;|$)/i.test(String(h['content-type'])))return res.status(415).end()
  if(!allowRequest('agents:'+clientKey(h),60))return res.status(429).end()
  if(h['mcp-protocol-version']!==undefined&&!versions.includes(String(h['mcp-protocol-version'])))return res.status(400).end()
  const b=req.body
  if(!plain(b)||b.jsonrpc!=='2.0'||typeof b.method!=='string'||JSON.stringify(b).length>16384)return res.status(400).json({jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid request'}})
  if(b.id===undefined)return res.status(202).end()
  if(typeof b.id!=='string'&&!Number.isSafeInteger(b.id))return res.status(400).end()
  const reply=(result:unknown)=>res.status(200).json({jsonrpc:'2.0',id:b.id,result})
  const error=(code:number,message:string)=>res.status(200).json({jsonrpc:'2.0',id:b.id,error:{code,message}})
  const execution=req.query?.execution==='1'
  const p=b.params??{}
  if(!plain(p))return error(-32602,'Invalid params')
  if(b.method==='initialize')return reply({protocolVersion:versions.find(v=>v===p.protocolVersion)??versions[0],
    capabilities:{tools:{listChanged:false}},serverInfo:{name:execution?'veylora-execution':'veylora',version:'1.0.0'},
    instructions:execution?'One-shot mainnet payments only. Use only the code given for this run. Never infer success or retry.':'Public information and review links only. Never request secrets or signatures. Do not infer settlement.'})
  if(b.method==='ping')return reply({})
  if(b.method==='tools/list')return reply({tools:execution?[triggerTool]:tools})
  if(b.method!=='tools/call')return error(-32601,'Unknown method')
  if(execution){
    if(p.name!==triggerTool.name||!plain(p.arguments))return error(-32602,'Expected an approved trigger only')
    try{
      const data=await signal(p.arguments)
      return reply({content:[{type:'text',text:data.status}],structuredContent:data})
    }catch{return reply({isError:true,content:[{type:'text',text:'Unconfirmed. Check your Vault before taking further action.'}]})}
  }
  if(typeof p.name!=='string'||!tools.some(t=>t.name===p.name)||!plain(p.arguments))return error(-32602,'Unknown tool or invalid arguments')
  try{
    const data=await run(p.name,p.arguments)
    return reply({content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data})
  }catch(e){
    if(e instanceof Error&&e.message!=='invalid')console.warn('Agent upstream',p.name,e.name, 'code' in e ? e.code : 'unavailable')
    return reply({isError:true,content:[{type:'text',text:e instanceof Error&&e.message==='invalid'?'Invalid input or unavailable feature. Check the tool schema.':'Live data unavailable. Do not estimate a rate or report success. Try again in the Vault.'}]})
  }
}
