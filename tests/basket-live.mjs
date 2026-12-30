// Opt-in, read-only. Runs the actual factory and basket bytecode under eth_call.
import {compileBaskets} from '../strategies/compile.mjs'
import {encodeFunctionData,decodeFunctionResult,toHex} from 'viem'
import assert from 'node:assert/strict'
import {promisify} from 'node:util'
import {execFile} from 'node:child_process'
const {preview,factory}=compileBaskets()
const to='0x0000000000000000000000000000000000012a90'
const fac='0x0000000000000000000000000000000000012a92'
const balance=toHex(10000n*10n**18n)
async function call(functionName,args){
 const data=encodeFunctionData({abi:preview.abi,functionName,args})
 const body=JSON.stringify({jsonrpc:'2.0',method:'eth_call',id:1,params:[{to,from:'0x0000000000000000000000000000000000012a91',data},'latest',{[to]:{code:preview.runtime,balance},[fac]:{code:factory.runtime}}]})
 const {stdout}=await promisify(execFile)('curl',['-fsS','--max-time','60','-H','content-type: application/json','--data',body,'https://rpc.hyperliquid.xyz/evm'])
 const result=JSON.parse(stdout)
 if(result.error)throw Error(result.error.message)
 return decodeFunctionResult({abi:preview.abi,functionName,data:result.result})
}
await Promise.all([
 call('testFactory',[fac]).then(ok=>{assert.equal(ok,true);console.log('factory, entry rollback, partial credit withdrawal, isolated LP removal and owner claims passed')}),
 ...[[400,300,200,200,true],[400,300,200,1,false],[0,0,100,100,true],[100,0,0,100,true],[0,100,0,100,true]].map(async ([l,k,p,t,moved])=>{
 const result=await call('demo',[[l,k,p].map(x=>BigInt(x)*1000000n),500n,BigInt(t)*1000000n])
 assert.equal(result[5],moved)
 console.log('pass',l,k,p,t,moved)
 })])
