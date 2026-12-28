const $=s=>document.querySelector(s)
const endpoint='https://veyloramarket.xyz/api/mcp'
const formats=[
 [$('#snippet').textContent,'Copy prompt',$('#hint').textContent],
 ['claude mcp add --transport http veylora '+endpoint,'Copy command','Run in your project terminal. Use /mcp in Claude Code to check the connection.'],
 ['codex mcp add veylora --url '+endpoint,'Copy command','Run in your terminal, then check with codex mcp list.'],
 [endpoint,'Copy URL','Add this remote server to a client that supports Streamable HTTP. No API key needed.']]
function setup(group,snippet,copy,hint,choices,change=()=>{}){
 let selected=0
 const buttons=[...document.querySelectorAll(group+' button')]
 const output=$(snippet),control=$(copy),help=$(hint)
 buttons.forEach((b,i)=>b.onclick=()=>{
   selected=i
   buttons.forEach(el=>el.setAttribute('aria-pressed',String(b===el)))
   ;[output.textContent,control.textContent,help.textContent]=choices[i]
   change(i)
 })
 control.onclick=async()=>{
   const n=selected
   try{
     await navigator.clipboard.writeText(choices[n][0])
     if(selected===n)help.textContent='Copied. '+choices[n][2]
   }catch{
     if(selected!==n)return
     const r=document.createRange();r.selectNodeContents(output)
     const s=getSelection();s.removeAllRanges();s.addRange(r)
     help.textContent='Text selected. Use Copy on your device.'
   }
 }
}
setup('#options','#snippet','#copy','#hint',formats)
const local='veylora-private -- node "$HOME/veylora-private.mjs"'
const installHint='Save the plugin first. Run this command once to connect it.'
setup('#private-options','#private-text','#private-copy','#private-hint',[
 [$('#private-text').textContent,'Copy prompt',$('#private-hint').textContent],
 ['claude mcp add --transport stdio '+local,'Copy command',installHint],
 ['codex mcp add '+local,'Copy command',installHint],
 [JSON.stringify({mcpServers:{'veylora-private':{command:'node',args:['/absolute/path/to/veylora-private.mjs']}}},null,2),'Copy JSON','Replace the example path with the full path to the downloaded plugin.']
],i=>{$('#install').hidden=i===0})
const samples=[['swap_quote',{from:'HYPE',amount:'0.01'}],['market_snapshot',{market:'stake'}],['market_snapshot',{market:'lend'}],['vault_link',{action:'payroll'}]]
let serial=0
document.querySelectorAll('#samples button').forEach((b,i)=>b.onclick=async()=>{
 const id=++serial,[name,args]=samples[i],out=$('#result'),a=$('#review')
 $('#tool').textContent=name.toUpperCase()
 out.textContent='Checking…';a.hidden=true
 try{
 const res=await fetch('/api/mcp',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:args}}),signal:AbortSignal.timeout(22000)})
 const d=(await res.json()).result?.structuredContent
 if(id!==serial)return
 if(!res.ok||!d||!d.review.startsWith('https://veyloramarket.xyz/'))throw Error()
 out.textContent=['Minimum '+d.minimumOutput+' USDC\nVault fee '+d.feeBps/100+'% · Impact '+d.impactBps/100+'%\nRequote in the Vault before spending.',d.kHypeSupply+' kHYPE issued\nKinetiq · Block '+d.block,'Supply '+d.supplyAprPercent+'% APR · Borrow '+d.borrowAprPercent+'% APR\n'+d.availableUSDC+' USDC available\nMorpho · Block '+d.block,'HYPE payroll\nOpen your Vault to prepare payments. Nothing has been sent.'][i]
 a.href=d.review;a.hidden=false
 }catch{if(serial===id)out.textContent='Request unavailable. Try again or open your Vault.'}
})
const ctx=$('canvas').getContext('2d')
function paint(ms){
 const t=ms*.00027
 ctx.clearRect(0,0,960,760)
 ctx.save();ctx.translate(480,380)
 for(let k=0;k<4;k++){
 ctx.rotate(Math.PI/2)
 for(let i=0;i<48;i++){
 const r=i/48,a=.24*Math.sin(t+r*3.4),s=1-r*.68
 ctx.save();ctx.rotate(a);ctx.scale(s,s);ctx.beginPath();ctx.moveTo(0,0)
 ctx.bezierCurveTo(16,-214,99,-290,290,-290);ctx.bezierCurveTo(290,-99,214,-16,0,0)
 ctx.strokeStyle='rgba(9,10,12,'+(.54+.45*Math.cos(5*r+t))+')';ctx.lineWidth=1.7/s;ctx.stroke();ctx.restore()
 }}
 ctx.restore()
}
paint(0)
const execUrl=$('#trigger-url').textContent
const execHint=$('#trigger-hint').textContent
setup('#execution-formats','#trigger-url','#trigger-copy','#trigger-hint',[
 [execUrl,'Copy URL',execHint],
 ['claude mcp add --transport http veylora-execution "'+execUrl+'"','Copy command',execHint],
 ['codex mcp add veylora-execution --url "'+execUrl+'"','Copy command',execHint]
])
