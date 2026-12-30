import test from 'node:test'
import assert from 'node:assert/strict'
import {decodeFunctionData,erc20Abi} from 'viem'
import {compileBaskets} from '../strategies/compile.mjs'
import {monitor,openBasket,checkEntry} from '../strategies/client.mjs'
const {basket}=compileBaskets()
const address='0x0000000000000000000000000000000000000001',owner='0x0000000000000000000000000000000000000002'
const client={getChainId:()=>999,getCode:()=>basket.runtime,getBlock:()=>({timestamp:10n}),
  readContract:({functionName:f})=>({owner,keeper:address,sum:0n,remaining:1n,expiry:100n,due:true})[f]}
test('atomic and exact approval, bounded entry',async()=>{
 const req=await openBasket(client,{request:r=>r},address,owner,[100n,200n,300n],500,3,{timestamp:10n,outputs:[1000n,2000n,3000n]},address)
 const [{atomicRequired,calls}]=req.params
 assert.equal(atomicRequired,true)
 assert.deepEqual(decodeFunctionData({abi:erc20Abi,data:calls[0].data}).args,[address,600n])
 assert.deepEqual(decodeFunctionData({abi:basket.abi,data:calls[1].data}).args,[[100n,200n,300n],130n,500n,3n,[995n,1990n,2985n],address])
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
test('stale quote and missing position rejected',async()=>{
 for(const quote of [{timestamp:1n,outputs:[10n,10n,10n]},{timestamp:100n,outputs:[0n,10n,10n]}])
 await assert.rejects(openBasket({...client,getBlock:()=>({timestamp:100n})},{},address,owner,[10n,10n,10n],500,3,quote,address),/Invalid or stale quote|Invalid floors/)
})
test('wallet status alone cannot confirm settlement',async()=>{
 const verify=status=>checkEntry(client,{request:()=>status},'id',address,owner,[1n,2n,3n])
 assert.equal(await verify({status:100}),'pending')
 await assert.rejects(verify({status:200,atomic:false}),/Bundle not confirmed/)
 await assert.rejects(verify({status:400}),/Bundle not confirmed/)
})
test('require the policy event and matching allocation',async()=>{
 const {encodeEventTopics,encodeAbiParameters}=await import('viem')
 const log={address,topics:encodeEventTopics({abi:basket.abi,eventName:'Policy'}),data:encodeAbiParameters([{type:'uint256'},{type:'uint256'},{type:'uint256'}],[500n,3n,100n])}
 const wallet={request:()=>({status:200,chainId:'0x3e7',atomic:true,receipts:[{transactionHash:'hash'}]})}
 const verify=(logs,amounts)=>checkEntry({...client,getTransactionReceipt:()=>({status:'success',logs}),readContract:r=>r.functionName==='target'?r.args[0]+1n:owner},wallet,'id',address,owner,amounts)
 await assert.rejects(verify([],[]),/No basket receipt/)
 await assert.rejects(verify([log],[3n,2n,1n]),/Allocation mismatch/)
 assert.equal(await verify([log],[1n,2n,3n]),'confirmed')
})
