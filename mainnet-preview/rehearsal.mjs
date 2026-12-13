import {
  GLOAM_ARTIFACTS_URL, PQ_ARTIFACTS, CIRCUIT_SHA256, pqProver, pqWasmBackend,
  mainnetNetwork, pqNetwork, NATIVE_ASSET, IncrementalMerkleTreePoseidon,
  buildShieldBoundIntent, buildPrivateSendIntent, buildUnshieldIntent,
  generateReceiveKey, sealToReceiveTag, openSealedTicket, isPostQuantumTicket,
  encodeNotePackage, decodeNotePackage, notePackageToExport, randomNoteSeed,
  encodeShortClaim, decodeShortClaim,
} from 'gloam-mainnet-preview'
import { ELYSIUM_MAINNET } from './inspect.mjs'

export const rehearsalFlows = Object.freeze({
  payment: 'Private payment',
  invoice: 'Private invoice',
  claim: 'Recipient-only claim',
  giveaway: 'Open giveaway',
  code: 'Code-protected giveaway',
})
const fixtureAddress = '0x00000000000000000000000000000000000000A1'
const bridgeUSDC = '0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65'
const assetPlan = Object.freeze({
  HYPE: {asset:NATIVE_ASSET, deposit:1000000000000000n, payment:250000000000000n, display:'0.00025'},
  USDC: {asset:bridgeUSDC, deposit:1000000n, payment:250000n, display:'0.25'},
})
const byteCache = new Map()

async function pinned(file, expected) {
  if (!byteCache.has(file)) {
    byteCache.set(file, (async () => {
      const r = await fetch(`${GLOAM_ARTIFACTS_URL}/${file}`, {credentials:'omit', signal:AbortSignal.timeout(30000)})
      if (!r.ok) throw new Error('Proof files are unavailable')
      const bytes = new Uint8Array(await r.arrayBuffer())
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
      const hex = Array.from(digest, b=>b.toString(16).padStart(2,'0')).join('')
      if (hex !== expected) throw new Error('Proof file integrity check failed')
      return bytes
    })().catch(error => { byteCache.delete(file); throw error }))
  }
  return (await byteCache.get(file)).slice()
}

function requireValue(condition, message) { if (!condition) throw new Error(message) }
function sameAddress(a,b) { return typeof a==='string' && a.toLowerCase()===b.toLowerCase() }
function proofBytes(intent, method, pool) {
  requireValue(intent.chainId===99901 && sameAddress(intent.exec?.poolAddress,pool) && intent.exec.fn===method, 'Intent has the wrong network, pool or method')
  const proof=intent.exec.args[method==='shieldBound'?3:0]
  requireValue(typeof proof==='string' && /^0x(?:[a-f\d]{2})+$/i.test(proof) && proof.length>514, 'Unexpected proof format')
  return (proof.length-2)/2
}

async function codeKey(code,salt) {
  const material=await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:600000,salt},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}

// Rehearsal key and note never leave this browser worker. There is no public
// claim or relay: the code-unlock behavior is checked on a local fixture.
async function codeRoundTrip(pkg) {
  const salt=crypto.getRandomValues(new Uint8Array(16))
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const correct=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')
  const opts={name:'AES-GCM',iv,additionalData:new TextEncoder().encode('VeyLora mainnet rehearsal v1')}
  const sealed=await crypto.subtle.encrypt(opts,await codeKey(correct,salt),new TextEncoder().encode(pkg))
  let rejected=false
  try { await crypto.subtle.decrypt(opts,await codeKey(correct+'x',salt),sealed) } catch { rejected=true }
  requireValue(rejected,'Incorrect code unlocked the giveaway')
  return new TextDecoder('utf-8',{fatal:true}).decode(await crypto.subtle.decrypt(opts,await codeKey(correct,salt),sealed))
}

export async function rehearse(symbol, flow, progress=()=>{}) {
  requireValue(Object.hasOwn(assetPlan,symbol) && Object.hasOwn(rehearsalFlows,flow),'Unknown rehearsal')
  const cfg=assetPlan[symbol], network=pqNetwork(mainnetNetwork('elysium')), pool=network.pool
  requireValue(network.chainId===ELYSIUM_MAINNET.chainId && network.proofSystem==='pq' && network.deployBlock===BigInt(ELYSIUM_MAINNET.deployBlock) && sameAddress(pool,ELYSIUM_MAINNET.vault), 'Pinned SDK network did not match')
  if(symbol==='USDC') requireValue(network.assets.some(x=>x.symbol==='USDC'&&x.decimals===6&&sameAddress(x.address,bridgeUSDC)),'SDK USDC asset did not match')
  const scoped={chainId:network.chainId,poolAddress:pool,asset:cfg.asset}
  const result=[]
  const pass=(title,detail)=>{result.push({title,detail});progress(title)}
  const recipient=await generateReceiveKey({postQuantum:true})
  const other=await generateReceiveKey({postQuantum:true})
  if(flow==='invoice'){
    // PQ receive tags do not fit the classic short invoice codec.
    const envelope = { v:1, scope:'mainnet-rehearsal', to:recipient.tag, amount:cfg.display, chainId:network.chainId, pool, asset:cfg.asset }
    const invoice = btoa(JSON.stringify(envelope)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
    const request = JSON.parse(atob(invoice.replaceAll('-','+').replaceAll('_','/')))
    requireValue(request.v===1 && request.scope==='mainnet-rehearsal' && request.to===recipient.tag &&
      request.amount===cfg.display && request.chainId===network.chainId && sameAddress(request.pool,pool) && sameAddress(request.asset,cfg.asset),
      'Invoice changed the amount, recipient, network or asset')
    pass('Invoice reviewed','Recipient, amount, asset and network verified before preparing the payment.')
  }
  progress('Verifying prover files')
  const backend=await pqWasmBackend(await pinned(PQ_ARTIFACTS.prover.file,PQ_ARTIFACTS.prover.sha256))
  const forCircuit=circuit=>{
    const prove=pqProver({backend,circuit,load:async()=>{
      const [blob,wasm]=await Promise.all([pinned(PQ_ARTIFACTS.blob[circuit].file,PQ_ARTIFACTS.blob[circuit].sha256),pinned(`${circuit}.wasm`,CIRCUIT_SHA256.wasm[circuit])])
      return {blob,wasm}
    }})
    return async input=>{
      const out=await prove(input)
      requireValue(await backend.verify(circuit,out.proofBytes,out.publicSignals),'The local proof verifier did not accept the proof')
      return out
    }
  }
  progress('Generating deposit proof')
  const deposit=await buildShieldBoundIntent({...scoped,amountWei:cfg.deposit,prover:forCircuit('shield')})
  const shieldSize=proofBytes(deposit,'shieldBound',pool)
  requireValue(deposit.exec.valueWei===(symbol==='HYPE'?cfg.deposit:0n),'Unexpected deposit value')
  const tree=new IncrementalMerkleTreePoseidon()
  await tree.init()
  const depositIndex=await tree.insert(BigInt(deposit.note.commitment))
  pass('Deposit proof verified locally',`${shieldSize.toLocaleString('en-US')} bytes. The note was added only to the local rehearsal tree.`)
  progress('Generating private payment proof')
  const payment=await buildPrivateSendIntent({...scoped,secretHex:deposit.note.secret,amountInWei:cfg.deposit,amountPayWei:cfg.payment,path:await tree.path(depositIndex),prove:forCircuit('transfer'),paySeed:randomNoteSeed().seed})
  const sendSize=proofBytes(payment,'transfer',pool)
  requireValue(BigInt(payment.changeNote.amountWei)+BigInt(payment.paymentNote.amountWei)===cfg.deposit,'Payment did not conserve balance')
  const paymentIndex=await tree.insert(BigInt(payment.paymentNote.commitment))
  await tree.insert(BigInt(payment.changeNote.commitment))
  const pkg={...payment.paymentNote,chainId:network.chainId,pool}
  const wire=encodeNotePackage(pkg)
  let opened
  if(flow==='giveaway'){
    const short=encodeShortClaim(pkg)
    requireValue(short,'Could not encode open giveaway')
    opened=await decodeShortClaim(short)
  }else if(flow==='code'){
    opened=decodeNotePackage(await codeRoundTrip(wire))
  }else{
    const ticket=await sealToReceiveTag(wire,recipient.tag)
    requireValue(isPostQuantumTicket(ticket),'Ticket did not use the new receive key format')
    let rejected=false
    try{ await openSealedTicket(ticket,other) }catch{ rejected=true }
    requireValue(rejected,'An unrelated receive key opened the note')
    opened=decodeNotePackage(await openSealedTicket(ticket,recipient))
  }
  requireValue(opened.chainId===network.chainId && sameAddress(opened.pool,pool) && sameAddress(opened.asset,cfg.asset), 'Opened note has the wrong network, vault or asset')
  const note=await notePackageToExport(opened)
  requireValue(note.commitment===payment.paymentNote.commitment && BigInt(note.amountWei)===cfg.payment, 'Opened note did not match the payment')
  const detail=flow==='giveaway'?'The open claim decoded to the same note.':flow==='code'?'Wrong code rejected; correct code opened the note.':'Only the intended receive key opened the note.'
  pass('Payment proof and delivery checked locally',`${sendSize.toLocaleString('en-US')} bytes. ${detail}`)
  progress('Generating direct withdrawal proof')
  const exitIntent=await buildUnshieldIntent({...scoped,secretHex:note.secret,amountWei:cfg.payment,to:fixtureAddress,path:await tree.path(paymentIndex),prove:forCircuit('unshield')})
  const exitSize=proofBytes(exitIntent,'unshield',pool)
  requireValue(sameAddress(exitIntent.exec.args[4],fixtureAddress) && exitIntent.exec.args[5]===cfg.payment,'Withdrawal destination or amount changed')
  pass('Withdrawal proof verified locally',`${exitSize.toLocaleString('en-US')} bytes. Bound to the rehearsal address and gross amount. Nothing was submitted.`)
  return result
}
