import { Buffer } from 'buffer'
import { rehearse } from './rehearsal.mjs'

// The lazy circomlibjs browser bundle expects Buffer in the worker.
if (typeof globalThis.Buffer === 'undefined') globalThis.Buffer = Buffer

self.addEventListener('message', async event=>{
  const {asset,flow}=event.data ?? {}
  let last='Preparing rehearsal'
  try {
    const evidence=await rehearse(asset,flow,status=>{
      last=status
      self.postMessage({stage:'progress',status})
    })
    self.postMessage({stage:'result',evidence})
  } catch(error) {
    // Report only fixed diagnostic labels, never calldata, notes or keys.
    const msg=error instanceof Error ? error.message : ''
    const reason=/integrity/i.test(msg)?'A proof file failed its integrity check.':/timeout|timed out|fetch|unavailable|network|load/i.test(msg)?'A proof file could not be loaded. Try again.':/Buffer|process is not|window is not|require is not|WebAssembly|out of bounds|memory/i.test(msg)?'This browser could not run the proof engine.':/did not|wrong|Unexpected|not match/i.test(msg)?'A rehearsal result did not match the expected values.':'A rehearsal check failed.'
    self.postMessage({stage:'error',reason:`${last}: ${reason} No transaction was submitted.`})
  }
})
