import test from 'node:test'
import assert from 'node:assert/strict'
import { released, stages } from '../src/lib/vault-series.ts'
import { convert, limit, interest, rates, units, show, wad } from '../src/lib/market-math.ts'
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
