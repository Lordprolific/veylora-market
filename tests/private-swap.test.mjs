import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { ELYSIUM_SWAP_POOLS, vaultSwapRouter, sendSwap, readSwapOutcome, relaySwapCall } from '@gloamtrade/sdk'

const bundle=await build({stdin:{contents:"export * from './src/lib/private-swap';export * from './api/hype-relay'",resolveDir:process.cwd()},
  external:['@gloamtrade/sdk'],platform:'node',bundle:true,format:'cjs',write:false})
const entry={exports:{}}
Function('module','exports','require',bundle.outputFiles[0].text)(entry,entry.exports,createRequire(import.meta.url))
const {reviewQuote,checkSwapPlan,relayRequest,swapPool,priceEntry,isFinal}=entry.exports
const hex=(n,c='1')=>'0x'+c.repeat(2*n)
const chainId=99901,router=vaultSwapRouter(chainId),native=hex(20,'0'),usdc=ELYSIUM_SWAP_POOLS[0].currency1
const unused=hex(64,'0'),deadline=String(Math.floor(Date.now()/1000)+600)
const raw={action:'swap',chainId,router,exitKey:hex(20),deadline,
  spend:{proof:hex(152832),root:hex(32),nullifier:hex(32),asset:native,amount:'10000000'},
  deposit:{proof:hex(60000),asset:usdc,amount:'1000000',commitment:hex(32,'2')},
  refund:{proof:unused,asset:native,amount:'9900000',commitment:hex(32,'3')},route:[ELYSIUM_SWAP_POOLS[0]]}

for(const stable of [false,true]){
  const from=stable?'USDC':'HYPE',assetIn=stable?usdc:native,assetOut=stable?native:usdc
  const q={pool:swapPool,chainId,router,via:'relay',assetIn,assetOut,amountIn:100n,quotedAt:1000,
    feeBps:10,plan:{amountIn:100n,amountOut:50n,impactBps:100,feeBps:10}}
  test(from+' quote, expiry, caps and impact',()=>{
    reviewQuote(q,from,100n,30999)
    assert.throws(()=>reviewQuote(q,from,100n,31000))
    for(const bad of [{chainId:1},{router:native},{pool:native},{assetOut:assetIn},{via:'wallet'},{amountIn:101n},
      ...[{amountOut:0n},{amountOut:10n**20n},{impactBps:201},{impactBps:null}].map(p=>({plan:{...q.plan,...p}}))])
      assert.throws(()=>reviewQuote({...q,...bad},from,100n,1500))
  })
  test(from+' refuses changed output, fees and misdirected recovery',()=>{
    const recovery={chainId,pool:swapPool,router,spent:{asset:assetIn},out:{asset:assetOut},refund:{asset:assetIn}}
    checkSwapPlan({recovery,plan:q.plan},q,from)
    for(const bad of [{amountOut:49n},{feeBps:11},{amountIn:99n},{impactBps:300}])
      assert.throws(()=>checkSwapPlan({recovery,plan:{...q.plan,...bad}},q,from))
    assert.throws(()=>checkSwapPlan({recovery:{...recovery,out:recovery.spent},plan:q.plan},q,from))
  })
  test(from+' SDK relay wire format and refund',async()=>{
    const body={...raw,spend:{...raw.spend,asset:assetIn},deposit:{...raw.deposit,asset:assetOut},
      refund:{...raw.refund,asset:assetIn},route:[ELYSIUM_SWAP_POOLS[Number(stable)]]}
    delete body.action
    await relaySwapCall({action:'swap',body},{url:'/api/hype-relay',fetch:async(_,init)=>{
      const payload=JSON.parse(init.body)
      assert.ok(relayRequest(payload,stable))
      assert.equal(relayRequest(payload,!stable),undefined)
      assert.equal(relayRequest(payload,'veylora'),undefined)
      return Response.json({ok:true,hash:hex(32)})
    }})
    const refund={...body,action:'swap',unshieldTx:hex(32),deadline:'1',spend:{...body.spend,proof:unused},
      deposit:{...body.deposit,proof:unused},refund:{...body.refund,proof:hex(60000)}}
    assert.ok(relayRequest(refund,stable))
    assert.equal(relayRequest({...refund,unshieldTx:'wrong'},stable),undefined)
  })
}
test('rejects extra data, arbitrary routes, old deadlines, large inputs and stub proofs',()=>{
  for(const bad of [{secret:'x'},{chainId:1},{router:native},{deadline:'1'},{route:[]},{route:[{...raw.route[0],hooks:hex(20)}]},
    {spend:{...raw.spend,amount:String(10n**18n)}},{spend:{...raw.spend,proof:'0x535455425051'+'ab'.repeat(700)}}])
    assert.equal(relayRequest({...raw,...bad},false),undefined)
})
test('no submission if persistence fails and recovery saved before timeout',async()=>{
  const intent={relay:{action:'swap',body:raw},recovery:{info:{}}}
  const order=[]
  const submit=async()=>{order.push('sent');throw Error('timeout')}
  await assert.rejects(sendSwap({intent,submit,save:async()=>{throw Error('disk')}}),/disk/)
  assert.deepEqual(order,[])
  await assert.rejects(sendSwap({intent,submit,save:async()=>order.push('saved')}),/timeout/)
  assert.deepEqual(order,['saved','sent'])
})
test('chain outcome keeps escrow and pending swaps open',async()=>{
  for(const state of ['pending','expired','swapped','refunded','refund_ready','closed']){
    const rec={pool:swapPool,spent:raw.spend,out:raw.deposit,refund:{...raw.refund,amountWei:'9900000'},info:{assetIn:native,amountIn:'10000000',deadline}}
    const client={getBlockNumber:async()=>7n,getBlock:async()=>({timestamp:state==='expired'?BigInt(deadline)+1n:1n}),
      readContract:async({functionName,args,blockNumber})=>{
        assert.equal(blockNumber,7n)
        return functionName==='isSpent'?!['expired','pending'].includes(state):
          args[0]===rec.out.commitment?state==='swapped':state==='refunded'
      },getBalance:async()=>state==='refund_ready'?9900000n:0n}
    assert.equal((await readSwapOutcome(client,rec)).state,state)
    assert.equal(isFinal(state),['swapped','refunded','closed'].includes(state))
  }
})
test('invalid inputs blocked before network access',async()=>{
  for(const amount of ['0','-1','0.101','1e-2'])await assert.rejects(priceEntry('HYPE',amount),/amount/)
})
test('proof fields, exact spent entry and both recovery notes must agree before relay',async()=>{
  const {refundAmountFor}=await import('@gloamtrade/sdk')
  const {bindSwap}=entry.exports
  const input={amountWei:'10000000',nullifier:raw.spend.nullifier}
  const refundAmount=refundAmountFor(10000000n,50)
  const out={...raw.deposit,amountWei:raw.deposit.amount}
  const refund={...raw.refund,amountWei:String(refundAmount)}
  const rec={chainId,pool:swapPool,router,routerVersion:3,spent:raw.spend,out,refund,
    info:{exitKey:raw.exitKey,deadline,amountIn:input.amountWei,out}}
  const body={...raw,spend:{...raw.spend,amount:10000000n},deposit:{...raw.deposit,amount:1000000n},refund:{...raw.refund,amount:refundAmount}}
  const intent={plan:{amountOut:1000000n,feeBps:50},recovery:rec,relay:{action:'swap',body}}
  bindSwap(intent,input,'HYPE')
  for(const bad of [{amountWei:'1'},{nullifier:hex(32,'f')}])assert.throws(()=>bindSwap(intent,{...input,...bad},'HYPE'))
  for(const bad of [{exitKey:hex(20,'7')},{spend:{...body.spend,amount:1n}},{deposit:{...body.deposit,commitment:hex(32,'f')}},{refund:{...body.refund,amount:2n}}])
    assert.throws(()=>bindSwap({...intent,relay:{action:'swap',body:{...body,...bad}}},input,'HYPE'))
  for(const bad of [{refund:{...raw.refund,amount:'10000001'}},{deposit:{...raw.deposit,proof:hex(258)}}])
    assert.equal(relayRequest({...raw,...bad},false),undefined)
})
