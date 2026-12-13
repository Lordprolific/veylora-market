import { inspectElysium } from './inspect.mjs'

const result = document.querySelector('#network-result')
const button = document.querySelector('#recheck')
async function check() {
  button.disabled = true
  result.textContent = 'Checking chain 99901 and the upstream vault…'
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const state = await inspectElysium({signal:controller.signal})
    result.textContent = `Chain ${state.chainId} confirmed. The upstream Gloam vault has deployed code at block ${state.block.toLocaleString('en-US')}. This does not verify VeyLora payment flows.`
  } catch {
    result.textContent = 'Could not confirm the Elysium mainnet vault from this connection. No funds can move from this page.'
  } finally {
    clearTimeout(timer)
    button.disabled = false
  }
}
button.addEventListener('click', check)
void check()

const form=document.querySelector('#run-form')
const status=document.querySelector('#run-status')
const evidence=document.querySelector('#run-evidence')
const go=form.querySelector('[type=submit]')
const stop=document.querySelector('#stop-run')
let worker=null
let timeout
function clearWorker(){
  clearTimeout(timeout)
  worker?.terminate(); worker=null
  go.disabled=false; stop.hidden=true
}
stop.addEventListener('click',()=>{clearWorker();status.textContent='Rehearsal stopped. No transaction was submitted.'})
form.addEventListener('submit',event=>{
  event.preventDefault()
  if(worker)return
  evidence.replaceChildren()
  status.textContent='Preparing rehearsal…'
  go.disabled=true;stop.hidden=false
  try {
    worker=new Worker(new URL('./rehearsal-worker.mjs',import.meta.url),{type:'module'})
  } catch {
    clearWorker();status.textContent='This browser could not start the proof rehearsal.';return
  }
  const current=worker
  timeout=setTimeout(()=>{clearWorker();status.textContent='The rehearsal took too long. No transaction was submitted.'},120000)
  worker.addEventListener('error',()=>{
    if(worker!==current)return
    clearWorker();status.textContent='The proof rehearsal could not start. No transaction was submitted.'
  })
  worker.addEventListener('message',({data})=>{
    if(worker!==current)return
    if(data.stage==='progress'){status.textContent=data.status;return}
    if(data.stage==='result' && Array.isArray(data.evidence)){
      for(const row of data.evidence){
        const li=document.createElement('li'), strong=document.createElement('strong'), detail=document.createElement('p')
        strong.textContent=row.title;detail.textContent=row.detail;li.append(strong,detail);evidence.append(li)
      }
      status.textContent='Rehearsal passed locally. No on-chain receipt or credit was created.'
    }else status.textContent=data.reason || 'Rehearsal did not complete.'
    clearWorker()
  })
  const data=new FormData(form)
  worker.postMessage({asset:data.get('asset'),flow:data.get('flow')})
})
