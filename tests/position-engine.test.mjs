import {test} from 'node:test'
import assert from 'node:assert/strict'
import {decodeFunctionData,erc20Abi,zeroAddress} from 'viem'
import positionModule from './position-module.mjs'
const {manager,blue,verifyMarket,params,usdc,khype,plan,sharesValue,isolated,sendReviewed,abi,cap}=positionModule
import {positionBridge,config} from '../multichain/routes.mjs'
const account='0x'+'1'.repeat(40),other='0x'+'2'.repeat(40)
const wad=10n**18n,m=10n**6n
const p={account,hype:5n*wad,stable:120n*m,receipt:3n*wad,supplied:50n*m,debt:10n*m,collateral:2n*wad,
  supplyShares:321n,debtShares:123n,room:80n*m,price:70n*10n**24n}
const decode=s=>decodeFunctionData({abi:s.approval?erc20Abi:abi,data:s.data})
test('HyperEVM pins the verified five-field market and rejects a different oracle',()=>{
  verifyMarket(params)
  assert.throws(()=>verifyMarket([usdc,khype,other,...params.slice(3)]))
  assert.throws(()=>isolated(account,account))
  assert.throws(()=>isolated(zeroAddress))
})
test('Kinetiq payable stake and queued withdrawal use the pinned manager',()=>{
  const a=plan('stake','1',p,0n)
  assert.equal(a.to,manager);assert.equal(a.value,wad);assert.equal(a.data,'0x3a4b66f1')
  assert.equal(plan('queue','2',p,2n*wad).data.slice(0,10),'0x6b174f35')
  assert.equal(plan('claim','0',p,0n).data.slice(0,10),'0xf3b38690')
  for(const n of ['0','-1','0.0000000000000000001','5'])assert.throws(()=>plan('stake',n,p,0n))
  assert.throws(()=>plan('claim','1.1',p,0n))
})
test('separate approval for each spender, no unlimited allowance and no silent overwrite',()=>{
  for(const [a,asset,spender,amount] of [['collateral',khype,blue,wad],['queue',khype,manager,wad],['supply',usdc,blue,m],['repay',usdc,blue,m]]){
    const first=plan(a,'1',p,0n)
    assert.equal(first.to,asset)
    assert.equal(decode(first).args[0].toLowerCase(),spender)
    assert.equal(decode(first).args[1],amount)
    assert.equal(decode(plan(a,'1',p,1n)).args[1],0n)
    assert.equal(plan(a,'1',p,amount).to,spender)
  }
})
test('Morpho recipients, individual assets and share-based exits',()=>{
  for(const [a,fn] of [['supply','supply'],['withdraw','withdraw'],['borrow','borrow'],['repay','repay'],['collateral','supplyCollateral'],['release','withdrawCollateral']]){
    const s=plan(a,'1',p,2n*wad)
    const {functionName,args}=decode(s)
    assert.equal(functionName,fn);verifyMarket(args[0]);assert.ok(args.includes(account))
    assert.equal(s.to,blue);assert.equal(s.value,0n)
    if(['withdraw','borrow','release'].includes(a))assert.equal(args.at(-1),account)
  }
  assert.equal(decode(plan('repayAll','',p,10010000n)).args[2],p.debtShares)
  assert.equal(decode(plan('withdrawAll','',p,0n)).args[2],p.supplyShares)
  assert.equal(sharesValue(10n,100n,1000000n,true),1n)
  assert.equal(sharesValue(10n,100n,1000000n,false),0n)
})
test('unavailable price disables risk increases while permitting repayment',()=>{
  const d={...p,price:0n}
  assert.equal(cap(p.collateral,p.price),84n*m)
  assert.throws(()=>plan('borrow','1',d,0n))
  assert.throws(()=>plan('release','1',d,0n))
  assert.equal(plan('repay','1',d,m).to,blue)
  for(const [a,n] of [['borrow','74.000001'],['withdraw','51'],['release','2'],['supply','121'],['repay','11']])assert.throws(()=>plan(a,n,p,0n))
  assert.throws(()=>plan('borrow','1',{...p,room:0n},0n))
})
test('no wallet write on review expiry, repricing, wrong chain or signer',async()=>{
  const s=plan('stake','1',p,0n),calls=[]
  let network='0x3e7',selected=account
  const provider={request:async({method,params})=>method==='eth_accounts'?[selected]:method==='eth_chainId'?network:calls.push(params[0])}
  const send=(fresh=s,t=Date.now()+10000)=>sendReviewed(provider,account,s,fresh,t)
  await assert.rejects(send(s,0))
  for(const bad of [{to:other},{data:'0x'},{value:0n},{amount:2n}])await assert.rejects(send({...s,...bad}))
  network='0x1863d';await assert.rejects(send());network='0x3e7';selected=other;await assert.rejects(send())
  assert.equal(calls.length,0);selected=account;await send()
  assert.deepEqual(calls,[{from:account,to:manager,data:s.data,value:'0xde0b6b3a7640000',chainId:'0x3e7'}])
})
test('isolated bridge routes do not change existing destinations or take recipient input',()=>{
  for(const [d,from,to] of [['out',99901,999],['back',999,99901]]){
    const r=positionBridge(d)
    assert.equal(r.fromChain,from);assert.equal(r.toChain,to)
    assert.equal(r.toAddress,undefined)
    assert.deepEqual(r.chains.to.allow,[to]);assert.equal(r.tokens.to.allow.length,2)
  }
  assert.equal(positionBridge('unknown'),null)
  assert.equal(config.toChain,99901)
})
test('interest during review cannot change shares or exceed the repayment buffer',async()=>{
  const next={...p,debt:p.debt+1n},approved=plan('repayAll','',p,0n)
  assert.deepEqual(plan('repayAll','',next,0n,approved.amount),approved)
  const reviewed=plan('repayAll','',p,approved.amount)
  let writes=0
  const provider={request:async({method})=>method==='eth_accounts'?[account]:method==='eth_chainId'?'0x3e7':++writes}
  const send=state=>sendReviewed(provider,account,reviewed,plan('repayAll','',state,approved.amount),Date.now()+10000)
  await send(next)
  await assert.rejects(send({...next,debtShares:124n}))
  await assert.rejects(send({...next,debt:11n*m}))
  assert.equal(writes,1)
})
test('simulate against same-block HyperEVM state, including denial before wallet access',async()=>{
  const {build}=await import('esbuild')
  const viem=await import('viem')
  const bundle=await build({entryPoints:['src/lib/hyper-market.ts'],bundle:true,external:['viem','viem/chains'],platform:'node',format:'cjs',write:false})
  const entry={exports:{}}
  let net=999,gas=250000n,price=70n*10n**24n,deny=false
  const calls=[]
  const fake={
    getChainId:async()=>net,getBlock:async()=>({number:25n,timestamp:BigInt(Math.floor(Date.now()/1000))}),
    getCode:async()=> '0x6022',getBalance:async()=>10n*wad,
    readContract:async({functionName:f,blockNumber,args})=>{
      assert.equal(blockNumber,25n)
      if(f==='market'||f==='position'||f==='idToMarketParams')assert.equal(args[0],verifyId)
      return ({totalSupply:100n*wad,balanceOf:10n*wad,position:[100n*m,0n,2n*wad],market:[500n*m,500n*m,100n*m,100n*m,BigInt(Math.floor(Date.now()/1000)),0n],idToMarketParams:params,price,borrowRateView:2000000000n,allowance:10n*wad})[f]
    },call:async tx=>{calls.push(tx);if(deny)throw Error('reverted');return {}},estimateGas:async()=>gas,getGasPrice:async()=>1n
  }
  const verifyId='0x96c47d3797394dd25e33f814216793a89d2e6edcc54d1dac3ab4c2b2d82a73b9'
  Function('module','exports','require',bundle.outputFiles[0].text)(entry,entry.exports,name=>name==='viem'?{...viem,createPublicClient:()=>fake}:{hyperEvm:{rpcUrls:{default:{http:['https://example.invalid']}}}})
  const {simulate}=entry.exports
  for(const a of ['stake','queue','claim','supply','withdraw','collateral','borrow','release'])await simulate(a,'1',account)
  assert.equal(calls.length,8)
  price=0n;await assert.rejects(simulate('borrow','1',account),/limit/)
  net=1;await assert.rejects(simulate('supply','1',account),/HyperEVM/)
  net=999;gas=100n*wad;await assert.rejects(simulate('stake','1',account),/fees/)
  deny=true;await assert.rejects(simulate('supply','1',account),/reverted/)
})
