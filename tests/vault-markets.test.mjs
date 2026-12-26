import test from 'node:test'
import assert from 'node:assert/strict'
import { released, stages } from '../src/lib/vault-series.ts'
import { convert, limit, interest, kinRates, projected, rates, units, show, wad } from '../src/lib/market-math.ts'
import { readFileSync } from 'node:fs'

test('series default to preview only and ship independently',()=>{
  for(const key of stages){
    assert.equal(released(key,true),true)
    assert.equal(released(key,false),false)
    assert.equal(released(key,true,''),false)
    for(const stage of stages)assert.equal(released(key,false,stage),stage===key)
  }
  assert.equal(released('pay',false,''),true)
  assert.equal(released('lend',false,'swap, lend'),true)
})
test('reject rounded, malformed, excessive and zero scenarios',()=>{
  for(const bad of ['1e2','-4','0','0.0000001','1000000000000','1.','0x12',''])assert.equal(units(bad,6),null)
  assert.equal(units('0.000001',6),1n)
  assert.equal(units('0.000000000000000001',18),1n)
  assert.equal(show(100000000000000000000n),'100')
  assert.equal(show(1n),'<0.00000001')
})
test('pool spot conversion accounts for token ordering and decimal precision',()=>{
  const sqrt=2n<<96n
  assert.equal(convert(wad,sqrt,true),4n*wad)
  assert.equal(convert(4n*wad,sqrt,false),wad)
  assert.throws(()=>convert(wad,0n,false))
})
test('lending rates apply utilisation, lender split and floor rounding',()=>{
  assert.deepEqual(rates(100n,50n,200n,1200n),{utilization:5000n,borrow:800n,supply:360n})
  assert.equal(rates(0n,0n,300n,200n).supply,0n)
  assert.throws(()=>rates(10n,11n,0n,0n))
  assert.equal(interest(100000000n,360n,365),3600000n)
  assert.equal(interest(100000000n,360n,30),295890n)
})
test('USDC borrowing and liquidation limits use independent oracle prices',()=>{
  assert.equal(limit(2n*wad,50n*wad,6500n),65000000n)
  assert.equal(limit(2n*wad,45n*wad,7700n),69300000n)
  assert.throws(()=>limit(wad,0n,6500n))
})
test('preview market reads never send user inputs or request a wallet signature',()=>{
  const src=readFileSync('src/lib/vault-markets.ts','utf8')
  assert.doesNotMatch(src,/sendTransaction|writeContract|signMessage|approve\(|window\.ethereum|localStorage|draft\./)
  assert.match(src,/id!==ELYSIUM_MAINNET_CHAIN_ID/)
  assert.match(src,/getBlock\(/)
})

test('both markets validate the chain, same-block reads, liquidity and oracle scaling',async()=>{
  const {build}=await import('esbuild')
  const viem=await import('viem')
  const bundle=await build({entryPoints:['src/lib/vault-markets.ts'],bundle:true,external:['viem'],platform:'node',format:'cjs',write:false})
  const entry={exports:{}}
  const sim={id:99901,age:0,stale:false}
  const values={
    slot0:1n<<96n,token0:'0x248888D396A546A69A188f3Deb476964e581E9d0',
    token1:'0xbA876237B0F021A6c6D852d6c26E107997cC5E81',liquidity:1n,totalDeposits:100000000n,
    totalBorrows:20000000n,baseRateBps:300n,slopeRateBps:500n,balanceOf:80000000n,borrowCap:50000000n,
    maxLtvBps:6500n,liqThresholdBps:7700n,getBorrowPrice:68n*wad,getLiquidationPrice:70n*wad,
    market:[100000000n,0n,20000000n,0n,1n,0n],price:70n*10n**24n,borrowRateView:1000000000n
  }
  const fake={
    getChainId:async()=>sim.id,
    getBlock:async()=>({number:451n,timestamp:BigInt(Math.floor(Date.now()/1000)-sim.age)}),
    readContract:async p=>{
      assert.equal(p.blockNumber,451n)
      if(sim.stale&&['price','getBorrowPrice'].includes(p.functionName))throw Error('stale')
      if(p.functionName==='borrowRateView'){
        const id=viem.keccak256(viem.encodeAbiParameters(viem.parseAbiParameters('address,address,address,address,uint256'),p.args[0]))
        assert.equal(id,'0x4bb7df1e48b6fe486059c262f7640866945d2357bc1e07515158e24be0771f97')
      }
      return values[p.functionName]
    }
  }
  Function('module','exports','require',bundle.outputFiles[0].text)(entry,entry.exports,()=>({...viem,createPublicClient:()=>fake}))
  const {readMarket}=entry.exports
  assert.equal((await readMarket('stake')).hypeFirst,false)
  assert.equal((await readMarket('lend')).supply,72n)
  assert.equal((await readMarket('borrow')).room,30000000n)
  const kin=await readMarket('borrow',true)
  assert.equal(kin.prices[0],70n*wad)
  assert.equal(kin.room,80000000n)
  assert.equal(kin.borrow,315n)
  sim.stale=true
  for(const provider of [true,false])assert.equal((await readMarket('borrow',provider)).prices,null)
  values.liquidity=0n
  await assert.rejects(readMarket('stake'),/liquidity/)
  sim.age=210
  await assert.rejects(readMarket('lend'),/recent/)
  sim.age=0;sim.id=999
  await assert.rejects(readMarket('borrow'),/recent/)
})

test('Kinlend rounds APR only for display, keeping precision for interest',()=>{
  const apr=kinRates(79000000n,100n,50n,0n)
  assert.equal(apr.borrow,25n)
  assert.equal(projected(100000000n,apr.annual,365),249134n)
  assert.equal(projected(100000000n,apr.lender,365),124567n)
})
