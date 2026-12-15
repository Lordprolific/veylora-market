import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {shieldEngine} from '../src/lib/bridge-shield.ts'
import {readFileSync} from 'node:fs'

test('rejects modified shield artifacts before instantiating WASM', async()=>{
  await assert.rejects(shieldEngine(async()=>new Uint8Array([0])),/Invalid proof artifact/)
})
if(process.env.VEY_PROOF_DIR) test('real proof, independent verification, binding, separation and transport size', async()=>{
  const load = async file => new Uint8Array(await readFile(process.env.VEY_PROOF_DIR+'/'+file))
  const recipient=await shieldEngine(load)
  const sender=await shieldEngine(load)
  for (const x of ['0','-1','0.100000000000000001','1e-3']) await assert.rejects(recipient.create(x))
  const request=await recipient.create('0.01')
  assert.deepEqual(Object.keys(request).sort(),['commitment','proof'])
  const result=await sender.inspect('0.01',JSON.parse(JSON.stringify(request)))
  assert.equal(result.source,999)
  assert.equal(result.destination,99901)
  assert.ok(readFileSync('src/lib/hype-vault-config.ts','utf8').includes(result.pool))
  assert.equal(result.payloadBytes,Math.ceil(result.proofBytes/32)*32+164)
  assert.equal(result.envelopeBytes,result.payloadBytes+320)
  assert.notEqual((await recipient.create('0.01')).commitment,request.commitment)
  await assert.rejects(sender.inspect('0.02',request))
  await assert.rejects(sender.inspect('0.01',{...request,commitment:'0x'+'00'.repeat(32)}))
  await assert.rejects(sender.inspect('0.01',{...request,proof:'0x'+(request.proof[2]==='0'?'1':'0')+request.proof.slice(3)}))
})
