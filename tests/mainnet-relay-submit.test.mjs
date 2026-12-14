import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {encodeAbiParameters,encodeEventTopics,encodeFunctionData,keccak256,parseAbi,zeroAddress} from 'viem'
import {privateKeyToAccount} from 'viem/accounts'
import {decodeRelayCall,parsePermit,previewAccess,submitApprovedPreviewCall} from '../server/mainnet-relay-submit.mjs'

const pool='0x'+'3'.repeat(40)
const account=privateKeyToAccount('0x'+'0'.repeat(63)+'1') // public test fixture, never funded or used on-chain
const abi=parseAbi(['function transfer(bytes proof,bytes32 root,bytes32 nullifier,bytes32[2] commitments)','function unshield(bytes proof,bytes32 root,bytes32 nullifier,address asset,address to,uint256 amount)'])
const proof='0x'+'12'.repeat(2600), w=x=>'0x'+x.repeat(64)
const recipient='0x'+'4'.repeat(40)
const eventAbi=parseAbi(['event Transferred(bytes32 indexed nullifier,bytes32[2] newCommitments)'])
const input=(functionName,args)=>({chainId:99901,data:encodeFunctionData({abi,functionName,args})})
const transfer=input('transfer',[proof,w('a'),w('b'),[w('c'),w('d')]])
const call=decodeRelayCall(transfer)
const now=1797211900000
const permitFields={chainId:99901,digest:call.digest,nonce:0,gas:'500000',gasPrice:'500000000',maxFee:'250000000000000',expiresAt:now+120000}
const permit=parsePermit(JSON.stringify(permitFields),now)
const missing=name=>{const e=new Error();e.name=name;throw e}
function client(extra={}) {
 const sent=[]
 return {sent,getTransactionReceipt:async()=>missing('TransactionReceiptNotFoundError'),getTransaction:async()=>missing('TransactionNotFoundError'),
  getTransactionCount:async()=>0,getBalance:async()=>permit.maxFee,getGasPrice:async()=>permit.gasPrice,
  estimateGas:async()=>permit.gas,call:async()=>({data:'0x'}),
  sendRawTransaction:async ({serializedTransaction})=>{sent.push(serializedTransaction); return keccak256(serializedTransaction)},
  ...extra}
}
const submit=(c,args={})=>submitApprovedPreviewCall({client:c,call,permit,account,pool,...args})
test('rejects a stale permit, high fee, wrong chain, and mismatched access credential',()=>{
 assert.equal(parsePermit(JSON.stringify({...permitFields,expiresAt:now}),now),null)
 assert.equal(parsePermit(JSON.stringify({...permitFields,gasPrice:'500000001'}),now),null)
 assert.throws(()=>decodeRelayCall({...transfer,chainId:99801}),/Invalid mainnet/)
 assert.throws(()=>decodeRelayCall(input('transfer',['0x'+'12'.repeat(256),w('a'),w('b'),[w('c'),w('d')]])),/Invalid mainnet proof/)
 const k='z'.repeat(43), h=createHash('sha256').update(k).digest('hex')
 assert.ok(previewAccess('Bearer '+k,h));assert.equal(previewAccess('Bearer '+'q'.repeat(43),h),false)
})
test('allows reviewed native withdrawal calldata but not an ERC-20 or zero destination',()=>{
 assert.equal(decodeRelayCall(input('unshield',[proof,w('a'),w('b'),zeroAddress,recipient,1n])).functionName,'unshield')
 assert.throws(()=>decodeRelayCall(input('unshield',[proof,w('a'),w('b'),pool,recipient,1n])),/Invalid preview withdrawal/)
 assert.throws(()=>decodeRelayCall(input('unshield',[proof,w('a'),w('b'),zeroAddress,zeroAddress,1n])),/Invalid preview withdrawal/)
})
test('replays produce the exact same hash and raw transaction; no writes when the permit mismatches',async()=>{
 const rpc=client()
 const first=await submit(rpc);const retry=await submit(rpc)
 assert.equal(first.state,'submitted');assert.equal(first.hash,retry.hash)
 assert.equal(rpc.sent[0],rpc.sent[1])
 await assert.rejects(submit(rpc,{permit:{...permit,digest:w('e')}}),/not approved/)
 assert.equal(rpc.sent.length,2)
})
test('blocks wrong nonce, insufficient gas, and failed simulation',async()=>{
 for(const [override,error] of [[{getTransactionCount:async()=>1},/nonce/],[{getBalance:async()=>0n},/insufficient gas/],[{call:async()=>{throw Error('reverted in simulation')}},/simulation/]]) {
  const rpc=client(override)
  await assert.rejects(submit(rpc),error)
  assert.equal(rpc.sent.length,0)
 }
})
test('does not resend after receipt or pending result, and does not call unknown evidence settled',async()=>{
 const pending=client({getTransaction:async()=>({})})
 assert.equal((await submit(pending)).state,'pending');assert.equal(pending.sent.length,0)
 const receipt=client({getTransactionReceipt:async()=>({status:'success',blockNumber:5n,blockHash:w('f'),logs:[]}),getBlock:async()=>({hash:w('f')})})
 assert.equal((await submit(receipt)).state,'unverified');assert.equal(receipt.sent.length,0)
 const reverted=client({getTransactionReceipt:async()=>({status:'reverted'})})
 assert.equal((await submit(reverted)).state,'reverted');assert.equal(reverted.sent.length,0)
})

test('requires the canonical receipt and exact commitments from the configured vault', async()=>{
 const log={address:pool,topics:encodeEventTopics({abi:eventAbi,eventName:'Transferred',args:{nullifier:w('b')}}),
  data:encodeAbiParameters([{type:'bytes32[2]'}],[[w('c'),w('d')]])}
 const base={status:'success',blockNumber:5n,blockHash:w('f'),logs:[log]}
 const mk=(receipt,hash=w('f'))=>client({getTransactionReceipt:async()=>receipt,getBlock:async()=>({hash})})
 assert.equal((await submit(mk(base))).state,'confirmed')
 assert.equal((await submit(mk(base,w('e')))).state,'unverified')
 assert.equal((await submit(mk({...base,logs:[{...log,address:recipient}]}))).state,'unverified')
})
