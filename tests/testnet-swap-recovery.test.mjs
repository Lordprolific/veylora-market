import assert from 'node:assert/strict'
import test from 'node:test'
import { matchesPendingTestSwap, pendingTestSwap, publicSwapMarker } from '../src/lib/testnet-swap-recovery.ts'
const sender='0x'+'a'.repeat(40), router='0x'+'b'.repeat(40), other='0x'+'c'.repeat(40)
const hash='0x'+'1'.repeat(64), row={hash,data:'0x1234',value:'100'}
test('the public swap record survives reload but is isolated by wallet',()=>{
  const data=new Map([[publicSwapMarker(sender),JSON.stringify(row)]])
  const reloaded={getItem:key=>data.get(key)??null}
  assert.deepEqual(pendingTestSwap(reloaded,sender),row)
  assert.equal(pendingTestSwap(reloaded,other),null)
  data.set(publicSwapMarker(sender),'bad')
  assert.throws(()=>pendingTestSwap(reloaded,sender))
})
test('recovery matches only the exact public call on the original account',()=>{
  const tx={hash,from:sender,to:router,value:100n,input:'0x1234'}
  assert.equal(matchesPendingTestSwap(row,sender,router,tx),true)
  assert.equal(matchesPendingTestSwap({...row,hash:undefined},sender,router,tx),true)
  for(const changed of [{from:other},{to:other},{input:'0x1235'},{value:101n},{hash:'0x'+'3'.repeat(64)}]){
    assert.equal(matchesPendingTestSwap(row,sender,router,{...tx,...changed}),false)
  }
})
