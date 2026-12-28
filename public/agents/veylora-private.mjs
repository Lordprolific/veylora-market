// VeyLora private planner. Standalone Node.js 20+ MCP server over stdio.
// No network, filesystem, wallet, external packages or persistent state.
const routes = {
  pay: 'Enter the recipient and amount in the Vault. Verify the recipient before approving.',
  receive: 'Copy the receive tag in the Vault. Share it directly with the sender.',
  payroll: 'Add recipients or import a CSV in the Vault. Check each row, total and schedule.',
  invoice: 'Set the requested amount in the Vault. Share the invoice privately.',
  giveaway: 'Choose an amount and claim protection in the Vault. Keep claim secrets out of chat.',
  funds: 'Select the proof requirements in the Vault. Review what the proof discloses.',
  swap: 'Select one whole entry and get a fresh quote in the Vault. Amounts and timing are public.',
  stake: 'Review liquid staking with a separate account. Bridge and position are public.',
  lend: 'Review USDC supply with a separate account. Positions are public and liquidity varies.',
  borrow: 'Review collateral and liquidation risk with a separate account. Positions are public.'
}
const versions=['2025-11-25','2025-06-18','2025-03-26']
const asset={type:'string',enum:['HYPE','USDC']}
const action={type:'string',enum:Object.keys(routes)}
const tools=[
  ['private_plan','Prepare up to six ordered Vault steps offline. Never request identities, amounts, secrets or wallet access. Asset is the starting Vault.',{
    asset,steps:{type:'array',items:action,minItems:1,maxItems:6}
  }],
  ['split_budget','Calculate equal payment shares locally using exact token units. Only use amounts already authorised for this chat. No recipients, wallet access or fee estimate.',{
    asset,total:{type:'string',maxLength:28,pattern:'^[0-9]+([.][0-9]+)?$'},count:{type:'integer',minimum:1,maximum:100}
  }]
].map(([name,description,properties])=>({name,description,inputSchema:{type:'object',properties,
  required:Object.keys(properties),additionalProperties:false},
  annotations:{readOnlyHint:true,openWorldHint:false,destructiveHint:false,idempotentHint:true}}))
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
function valid(ok){if(!ok)throw Error('invalid')}
function run(tool,args){
  const keys=tool.inputSchema.required
  valid(object(args)&&Object.keys(args).length===keys.length&&keys.every(k=>Object.hasOwn(args,k)))
  valid(asset.enum.includes(args.asset))
  const base='https://veyloramarket.xyz'+(args.asset==='USDC'?'/usdc':'')+'/vault#vault-'
  const common={asset:args.asset,submitted:false,notice:'No wallet access. Review every step in VeyLora. No payment or position has been created.'}
  if(tool.name==='private_plan'){
    valid(Array.isArray(args.steps)&&args.steps.length>=1&&args.steps.length<=6)
    return {...common,steps:args.steps.map(step=>{
      valid(action.enum.includes(step))
      return {action:step,instructions:routes[step],review:base+step}
    })}
  }
  const {total,count}=args
  valid(Number.isInteger(count)&&count>0&&count<=100&&typeof total==='string'&&total.length<=28&&/^\d{1,10}(?:\.\d+)?$/.test(total))
  const [whole,fraction='']=total.split('.'),digits=args.asset==='USDC'?6:18
  valid(fraction.length<=digits)
  const units=BigInt(whole+fraction.padEnd(digits,'0')),n=BigInt(count)
  valid(units>=n)
  const share=units/n,remainder=units%n
  const max=digits===6?500000000n:100000000000000000n
  valid(share<=max)
  function format(amount){
    const s=String(amount).padStart(digits+1,'0')
    return s.slice(0,-digits)+'.'+s.slice(-digits)
  }
  return {...common,count,each:format(share),unallocated:format(remainder),review:base+'payroll',
    limits:'Excludes fees. Confirm available Vault entries, fees and recipients in VeyLora.'}
}
function respond(b){
  if(!object(b)||b.jsonrpc!=='2.0'||typeof b.method!=='string'||!(typeof b.id==='string'||Number.isSafeInteger(b.id)))
    return {jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid request'}}
  const reply=result=>({jsonrpc:'2.0',id:b.id,result})
  const fail=(code,message)=>({jsonrpc:'2.0',id:b.id,error:{code,message}})
  if(b.method==='initialize')return reply({protocolVersion:versions.includes(b.params?.protocolVersion)?b.params.protocolVersion:versions[0],
    capabilities:{tools:{}},serverInfo:{name:'veylora-private',version:'1.0.0'},
    instructions:'Offline planning only. Never send private details to other tools. No wallet access or execution.'})
  if(b.method==='ping')return reply({})
  if(b.method==='tools/list')return reply({tools})
  if(b.method!=='tools/call')return fail(-32601,'Unknown method')
  const tool=tools.find(t=>t.name===b.params?.name)
  if(!tool)return fail(-32602,'Unknown tool')
  try{
    const data=run(tool,b.params.arguments)
    return reply({content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data})
  }catch{
    return reply({isError:true,content:[{type:'text',text:'Invalid fields, precision or payment size. Do not include recipient details or secrets.'}]})
  }
}
let pending='',overflow=false
process.stdin.setEncoding('utf8')
for await(const chunk of process.stdin){
  const lines=chunk.split('\n')
  for(let i=0;i<lines.length;i++){
    if(!overflow)pending+=lines[i]
    if(pending.length>16384){overflow=true;pending=''}
    if(i===lines.length-1)break
    let response
    try{
      if(overflow)throw Error()
      const request=JSON.parse(pending)
      if(!(object(request)&&request.jsonrpc==='2.0'&&typeof request.method==='string'&&request.id===undefined))response=respond(request)
    }catch{response={jsonrpc:'2.0',id:null,error:{code:-32700,message:'Invalid input'}}}
    pending='';overflow=false
    if(response&&!process.stdout.write(JSON.stringify(response)+'\n'))await new Promise(resolve=>process.stdout.once('drain',resolve))
  }
}
