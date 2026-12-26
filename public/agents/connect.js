const $=s=>document.querySelector(s)
const endpoint='https://veyloramarket.xyz/api/mcp'
const formats=[
 [$('#snippet').textContent,'Copy prompt',$('#hint').textContent],
 ['claude mcp add --transport http veylora '+endpoint,'Copy command','Run in your project terminal. Use /mcp in Claude Code to check the connection.'],
 ['codex mcp add veylora --url '+endpoint,'Copy command','Run in your terminal, then check with codex mcp list.'],
 [endpoint,'Copy URL','Add this remote server to a client that supports Streamable HTTP. No API key needed.']]
let selected=0
const buttons=[...document.querySelectorAll('#options button')]
buttons.forEach((b,i)=>b.onclick=()=>{
 selected=i
 buttons.forEach(el=>el.setAttribute('aria-pressed',String(b===el)))
 ;[$('#snippet').textContent,$('#copy').textContent,$('#hint').textContent]=formats[i]
})
$('#copy').onclick=async()=>{
 const n=selected
 try{await navigator.clipboard.writeText(formats[n][0]);if(selected===n)$('#hint').textContent='Copied. '+formats[n][2]}
 catch{const r=document.createRange();r.selectNodeContents($('#snippet'));const s=getSelection();s.removeAllRanges();s.addRange(r);$('#hint').textContent='Text selected. Use Copy on your device.'}
}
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
 for(let i=0;i<86;i++){
 const r=i/86,a=.24*Math.sin(t+r*3.4),s=1-r*.68
 ctx.save();ctx.rotate(a);ctx.scale(s,s);ctx.beginPath();ctx.moveTo(0,0)
 ctx.bezierCurveTo(16,-214,99,-290,290,-290);ctx.bezierCurveTo(290,-99,214,-16,0,0)
 ctx.strokeStyle='rgba(9,10,12,'+(.54+.45*Math.cos(5*r+t))+')';ctx.lineWidth=1.7/s;ctx.stroke();ctx.restore()
 }}
 ctx.restore()
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&!document.hidden)requestAnimationFrame(paint)
}
paint(0)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)requestAnimationFrame(paint)})
