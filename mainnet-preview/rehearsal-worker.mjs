import { rehearse } from './rehearsal.mjs'

self.addEventListener('message', async event=>{
  const {asset,flow}=event.data ?? {}
  try {
    const evidence=await rehearse(asset,flow,status=>self.postMessage({stage:'progress',status}))
    self.postMessage({stage:'result',evidence})
  } catch(error) {
    // Never include raw SDK inputs, stack traces, calldata or note secrets.
    const msg=error instanceof Error ? error.message : ''
    const reason=/integrity/i.test(msg)?'A proof file failed its integrity check.':/timeout|fetch|unavailable|network|load/i.test(msg)?'A proof file could not be loaded. Try again.':'A rehearsal check failed. No transaction was submitted.'
    self.postMessage({stage:'error',reason})
  }
})
