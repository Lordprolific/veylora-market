import test from 'node:test'
import assert from 'node:assert/strict'
import {decodeFunctionData,erc20Abi} from 'viem'
import {compileBaskets} from '../strategies/compile.mjs'
import {monitor,openBasket} from '../strategies/client.mjs'
const {basket}=compileBaskets()
const address='0x0000000000000000000000000000000000000001',owner='0x0000000000000000000000000000000000000002'
const client={getChainId:()=>999,getCode:()=>basket.runtime,getBlock:()=>({timestamp:10n}),
  readContract:({functionName:f})=>({owner,sum:0n,remaining:1n,expiry:100n,due:true})[f]}
test('atomic and exact approval, bounded entry',async()=>{
 const req=await openBasket(client,{request:r=>r},address,owner,[100n,200n,300n],500,3)
 const [{atomicRequired,calls}]=req.params
 assert.equal(atomicRequired,true)
 assert.deepEqual(decodeFunctionData({abi:erc20Abi,data:calls[0].data}).args,[address,600n])
 assert.deepEqual(decodeFunctionData({abi:basket.abi,data:calls[1].data}).args,[[100n,200n,300n],130n,500n,3n])
})
test('reject mismatches and excessive policy',async()=>{
 for(const [patch,bps] of [[{getChainId:()=>1},500],[{getCode:()=>'0x'},500],[{readContract:()=>address},500],[{},2100]])
 await assert.rejects(openBasket({...client,...patch},{},address,owner,[1n,2n,3n],bps,3),/Wrong chain|Unexpected contract|Owner mismatch|Invalid policy/)
})
for(const mode of ['execute','paused','expired','below','gas','failed'])test('keeper '+mode,async()=>{
 const ctrl=new AbortController(),writes=[]
 const wallet={account:address,chain:{id:999},writeContract:r=>{writes.push(r.functionName);return 'hash'}}
 const run=monitor({wallet,address,owner,gasPriceCap:5n,signal:ctrl.signal,client:{...client,
 readContract:r=>{
 if(mode==='paused'&&r.functionName==='remaining')return 0n
 if(mode==='expired'&&r.functionName==='expiry')return 10n
 if(mode==='below'&&r.functionName==='due'){ctrl.abort();return false}
 return client.readContract(r)},
 estimateContractGas:()=>100n,getGasPrice:()=>{if(mode==='gas'){ctrl.abort();return 6n}return 3n},
 simulateContract:()=>{},waitForTransactionReceipt:()=>{ctrl.abort();return {status:mode==='failed'?'reverted':'success'}}}})
 if(mode==='failed')await assert.rejects(run,/Rebalance failed/);else await run
 assert.deepEqual(writes,['execute','failed'].includes(mode)?['rebalance']:[])
})
