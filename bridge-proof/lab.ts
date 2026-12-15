import { shieldEngine } from '../src/lib/bridge-shield.ts'
declare const artifacts: Record<string,string>
const get = (id:string) => document.getElementById(id)!
const button = get('run') as HTMLButtonElement
const input = get('amount') as HTMLInputElement
const statusLine = get('status')
const read = async(name:string) => Uint8Array.from(atob(artifacts[name]),c=>c.charCodeAt(0))
function reset(){
  get('results').hidden=true
  statusLine.textContent='Local check only. No wallet required.'
}
input.oninput=reset
button.onclick=async()=>{
  reset()
  input.disabled=button.disabled=true
  try {
    const value=input.value.trim()
    if(!/^0(?:\.\d{1,18})?$/.test(value)||Number(value)<=0||Number(value)>0.1) {
      statusLine.textContent='Enter more than 0 and up to 0.1 HYPE.'
      return
    }
    statusLine.textContent='Building a one-time note and proof…'
    await new Promise(r=>setTimeout(r,65))
    const request=await (await shieldEngine(read)).create(value)
    statusLine.textContent='Verifying with a separate proof engine…'
    await new Promise(r=>setTimeout(r,65))
    const result=await (await shieldEngine(read)).inspect(value,request)
    get('bytes').textContent=result.proofBytes.toLocaleString()+' bytes'
    get('payload').textContent=result.envelopeBytes.toLocaleString()+' bytes'
    get('commit').textContent=result.commitment.slice(0,10)+'…'+result.commitment.slice(-8)
    get('results').hidden=false
    statusLine.textContent='Proof verified locally. No funds moved.'
  } catch {
    statusLine.textContent='Verification failed. Try a desktop browser with WebAssembly enabled.'
  } finally { input.disabled=button.disabled=false }
}
reset()
if(location.protocol === 'file:' || window.origin === 'null') {
  button.disabled=false
} else {
  statusLine.textContent='The isolated proof environment is unavailable. Please reopen the demo from the bridge.'
}
