import assert from 'node:assert/strict'
import test from 'node:test'
import {encodeAbiParameters,encodeEventTopics,numberToHex,parseAbi,toFunctionSelector} from 'viem'
import {bridgeRpc,nativeBridgeRequest,prepareNativeBridge,prepareNativeClaim,submitBridgePlan} from '../src/lib/elysium-bridge-wallet.ts'
import {BRIDGE,INBOX,OUTBOX} from '../src/lib/elysium-bridge-tracker.ts'
const account='0x1111111111111111111111111111111111111111'
const other='0x2222222222222222222222222222222222222222'
const arbSys='0x0000000000000000000000000000000000000064'
const hash='0x'+'a1'.repeat(32)
const id='0x'+'a2'.repeat(32)
const bh='0x'+'a3'.repeat(32)
const root='0x'+'a4'.repeat(32)
const word=n=>numberToHex(n,{size:32})
const amount=10n**15n

test('only exact native testnet calls, no caller-selected destination or opaque calldata', () => {
  assert.deepEqual(nativeBridgeRequest('deposit',account,'0.001'),{kind:'deposit',chain:998,from:account,to:INBOX,data:'0x439370b1',value:numberToHex(amount),amount,recipient:account})
  const reverse=nativeBridgeRequest('withdraw',account,'0.001')
  assert.equal(reverse.chain,99801)
  assert.equal(reverse.to,arbSys)
  assert.equal(reverse.data,'0x25e16063'+word(BigInt(account)).slice(2))
  for(const bad of ['0','1.1','1e-3','0.0000000000000000001','-1','1,2','']) assert.throws(()=>nativeBridgeRequest('withdraw',account,bad))
})
const abi=parseAbi([
  'event L2ToL1Tx(address caller,address indexed destination,uint256 indexed hash,uint256 indexed position,uint256 arbBlockNum,uint256 ethBlockNum,uint256 timestamp,uint256 callvalue,bytes data)',
  'event AssertionConfirmed(bytes32 indexed assertionHash,bytes32 blockHash,bytes32 sendRoot)',
])
const type = (type)=>({type})
const event = {
  address:arbSys,
  topics:encodeEventTopics({abi,eventName:'L2ToL1Tx',args:{destination:account,hash:31n,position:42n}}),
  data:encodeAbiParameters(['address','uint256','uint256','uint256','uint256','bytes'].map(type),[account,11n,12n,13n,amount,'0x']),
}
const rollup='0xEbf08e34941fd93a0Fc1cD89dbBF7447267039Df'
const confirmed={address:rollup,topics:encodeEventTopics({abi,eventName:'AssertionConfirmed',args:{assertionHash:id}}),data:encodeAbiParameters(['bytes32','bytes32'].map(type),[bh,root])}
function fakeRpc({wrongChain=false,wrongBridge=false,spent=false,wrongRoot=false,unconfirmed=false,balance='0x1000000000000000',price='0x5f5e100'}={}) {
  return async (chain,method,params)=>{
    if(method==='eth_chainId')return numberToHex(wrongChain ? 999 : chain)
    if(method==='eth_estimateGas')return '0x10000'
    if(method==='eth_gasPrice')return price
    if(method==='eth_getBalance')return balance
    if(method==='eth_getTransactionReceipt' && chain===99801)return {transactionHash:hash,status:'0x1',logs:[event]}
    if(method==='eth_getBlockByHash' && chain===99801)return {hash:bh,sendRoot:root,sendCount:unconfirmed?'0x2a':'0x2b'}
    if(method==='eth_blockNumber')return '0x800'
    if(method==='eth_getLogs')return [confirmed]
    if(method==='eth_call'){
      const sel=params[0].data.slice(0,10)
      if(sel===toFunctionSelector('bridge()'))return word(wrongBridge ? BigInt(other) : BigInt(BRIDGE))
      if(sel===toFunctionSelector('allowedOutboxes(address)'))return word(1)
      if(sel===toFunctionSelector('isSpent(uint256)'))return word(spent ? 1 : 0)
      if(sel===toFunctionSelector('latestConfirmed()'))return id
      if(sel===toFunctionSelector('getAssertion(bytes32)'))return encodeAbiParameters(['uint64','uint64','uint64','bool','uint8','bytes32'].map(type),[0n,0n,100n,true,2,word(0)])
      if(sel===toFunctionSelector('roots(bytes32)'))return wrongRoot ? word(0) : bh
      if(sel===toFunctionSelector('constructOutboxProof(uint64,uint64)'))return encodeAbiParameters(['bytes32','bytes32','bytes32[]'].map(type),[word(123),root,[word(456)]])
    }
    throw new Error('Unexpected RPC request')
  }
}
test('tests chain pairing and fee before opening the wallet', async () => {
  const plan=await prepareNativeBridge('deposit',account,'0.001',fakeRpc())
  assert.equal(plan.maximumFee,9830500000000n)
  const out=await prepareNativeBridge('withdraw',account,'0.001',fakeRpc())
  assert.equal(out.gasLimit,114688n)
  await assert.rejects(prepareNativeBridge('deposit',account,'0.001',fakeRpc({wrongBridge:true})),/Inbox/)
  await assert.rejects(prepareNativeBridge('deposit',account,'0.001',fakeRpc({wrongChain:true})),/testnet only/)
  await assert.rejects(prepareNativeBridge('withdraw',account,'0.001',fakeRpc({balance:'0x0'})),/enough test HYPE/)
})
test('only the matching withdrawal recipient can prepare an unspent proof against the confirmed Outbox root', async () => {
  const plan=await prepareNativeClaim(hash,account,fakeRpc())
  assert.equal(plan.kind,'claim');assert.equal(plan.to,OUTBOX);assert.equal(plan.chain,998);assert.equal(plan.value,'0x0');assert.equal(plan.amount,amount)
  await assert.rejects(prepareNativeClaim(hash,other,fakeRpc()),/listed as the withdrawal recipient/)
  await assert.rejects(prepareNativeClaim(hash,account,fakeRpc({spent:true})),/already been claimed/)
  await assert.rejects(prepareNativeClaim(hash,account,fakeRpc({wrongRoot:true})),/root could not be verified/)
  await assert.rejects(prepareNativeClaim(hash,account,fakeRpc({unconfirmed:true})),/not claimable yet/)
})
test('a switch to mainnet or another account fails closed; the checked tx is the one sent to the wallet', async () => {
  const plan=await prepareNativeBridge('deposit',account,'0.001',fakeRpc())
  const requests=[]
  const provider=(chain,id)=>({request:async function(args){
    requests.push(args)
    if(args.method==='eth_chainId')return numberToHex(chain)
    if(args.method==='eth_accounts')return [id]
    if(args.method==='eth_sendTransaction')return hash
    throw new Error('Unexpected wallet request')
  }})
  await assert.rejects(submitBridgePlan(provider(999,account),plan,fakeRpc()),/network changed/)
  await assert.rejects(submitBridgePlan(provider(998,other),plan,fakeRpc()),/account or network changed/)
  assert.equal(requests.filter(x=>x.method==='eth_sendTransaction').length,0)
  assert.equal(await submitBridgePlan(provider(998,account),plan,fakeRpc()),hash)
  assert.deepEqual(requests.at(-1).params,[{from:account,to:INBOX,data:'0x439370b1',value:numberToHex(amount),gas:numberToHex(plan.gasLimit),chainId:'0x3e6'}])
})

test('a small gas change fits the displayed allowance; a larger change does not open a wallet approval', async () => {
  const plan=await prepareNativeBridge('deposit',account,'0.001',fakeRpc())
  let approved=0
  const provider={request:async({method})=>{
    if(method==='eth_chainId')return '0x3e6'
    if(method==='eth_accounts')return [account]
    if(method==='eth_sendTransaction'){approved++;return hash}
  }}
  await assert.rejects(submitBridgePlan(provider,plan,fakeRpc({price:numberToHex(135_000_000)})),/quote increased/)
  assert.equal(approved,0)
  assert.equal(await submitBridgePlan(provider,plan,fakeRpc({price:numberToHex(110_000_000)})),hash)
  assert.equal(approved,1)
})
test('a rate-limited HyperEVM read falls back, but sending transactions is never an RPC option', async () => {
  const original=globalThis.fetch, requests=[]
  try {
    globalThis.fetch=async (url)=>{
      requests.push(url)
      return requests.length===1 ? new Response('',{status:429}) : Response.json({jsonrpc:'2.0',id:1,result:'0x3e6'})
    }
    assert.equal(await bridgeRpc(998,'eth_chainId'),'0x3e6')
    assert.deepEqual(requests,['https://rpc.hyperliquid-testnet.xyz/evm','https://998.rpc.thirdweb.com'])
    await assert.rejects(bridgeRpc(998,'eth_sendRawTransaction',['0x00']),/Only read-only/)
    assert.equal(requests.length,2)
  }finally{globalThis.fetch=original}
})
