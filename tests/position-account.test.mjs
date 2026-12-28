import {test} from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import {generatePrivateKey,privateKeyToAccount} from 'viem/accounts'
const bundle=await build({entryPoints:['src/lib/position-account.ts'],bundle:true,external:['viem'],platform:'node',format:'cjs',write:false})
const entry={exports:{}}
Function('module','exports','require',bundle.outputFiles[0].text)(entry,entry.exports,createRequire(import.meta.url))
const {positionAccount,verifyPositionAccount,tag}=entry.exports
const main='0x'+'1'.repeat(40)
const other=privateKeyToAccount(generatePrivateKey())
globalThis.location={origin:'https://example.invalid'}
test('same account is blocked before signing even with a second authorised address',async()=>{
  const provider={request:async({method})=>{assert.equal(method,'eth_accounts');return [main,other.address]}}
  assert.equal(await positionAccount(provider),main)
  await assert.rejects(verifyPositionAccount(provider,main,()=>tag(main)),/different account/)
})
test('request only account permissions, then read active address without signing',async()=>{
  const calls=[]
  const provider={request:async req=>{calls.push(req);return [other.address]}}
  assert.equal(await positionAccount(provider,'switch'),other.address)
  assert.deepEqual(calls,[{method:'wallet_requestPermissions',params:[{eth_accounts:{}}]},{method:'eth_accounts'}])
})
test('unsupported picker, cancellation, empty or invalid wallet response',async()=>{
  for(const code of [4001,4200,-32601]){
    await assert.rejects(positionAccount({request:async()=>{throw {code}}},'switch'),code===4001?/cancelled/:/Refresh account/)
  }
  assert.equal(await positionAccount({request:async()=>[]},'connect'),undefined)
  await assert.rejects(positionAccount({request:async()=>['bad']}))
})
test('verify a local proof, reject wrong signatures and account switches during the prompt',async()=>{
  for(const state of ['valid','invalid','switch']){
    let current=other.address
    const provider={request:async({method,params})=>{
      if(method==='eth_accounts')return [current]
      assert.equal(method,'personal_sign')
      assert.equal(params[1],other.address)
      if(state==='switch')current=main
      return other.signMessage({message:state==='invalid'?'unrelated':{raw:params[0]}})
    }}
    const result=verifyPositionAccount(provider,other.address,()=>tag(main))
    if(state==='valid')await result
    else await assert.rejects(result,state==='switch'?/changed/:/verify account/)
  }
})
