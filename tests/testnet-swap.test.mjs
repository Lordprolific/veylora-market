import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
const { outputFiles } = await build({entryPoints:['src/lib/elysium-test-swap.ts'],bundle:true,platform:'node',format:'esm',define:{'import.meta.env':'{}'},write:false})
const {swapAmount,swapOutput,testSwapCanSubmit}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'))
test('testnet quotes use exact 18- and 6-decimal units and enforce caps',()=>{
  assert.equal(swapAmount('0.001','HYPE'),10n**15n)
  assert.equal(swapAmount('1.234567','USDC'),1234567n)
  for(const [value,asset] of [['0','HYPE'],['0.010000000000000001','HYPE'],['10.000001','USDC'],['0.0000001','USDC'],['1e-3','HYPE']]){
    assert.throws(()=>swapAmount(value,asset))
  }
  assert.equal(swapOutput({from:'HYPE',out:1050000n,min:1039500n},true),'1.0395')
  assert.equal(testSwapCanSubmit,false)
})
