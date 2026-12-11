import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
const { outputFiles } = await build({entryPoints:['src/lib/elysium-test-swap.ts'],bundle:true,platform:'node',format:'esm',define:{'import.meta.env':'{}'},write:false})
const {swapAmount,swapOutput,testSwapCanSubmit,checkSwapGasBalance,swapErrorMessage}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'))
test('testnet quotes use exact 18- and 6-decimal units and enforce caps',()=>{
  assert.equal(swapAmount('0.001','HYPE'),10n**15n)
  assert.equal(swapAmount('1.234567','USDC'),1234567n)
  for(const [value,asset] of [['0','HYPE'],['0.010000000000000001','HYPE'],['10.000001','USDC'],['0.0000001','USDC'],['1e-3','HYPE']]){
    assert.throws(()=>swapAmount(value,asset))
  }
  assert.equal(swapOutput({from:'HYPE',out:1050000n,min:1039500n},true),'1.0395')
  assert.equal(testSwapCanSubmit,false)
})

test('swap checks native gas balance without comparing USDC units to HYPE',()=>{
  assert.throws(()=>checkSwapGasBalance('HYPE',100n,0n),/Elysium Testnet/)
  assert.throws(()=>checkSwapGasBalance('HYPE',100n,100n),/swap and gas/)
  assert.doesNotThrow(()=>checkSwapGasBalance('HYPE',100n,101n))
  assert.throws(()=>checkSwapGasBalance('USDC',100n,0n),/even when swapping USDC/)
  assert.doesNotThrow(()=>checkSwapGasBalance('USDC',100n,1n))
})

test('swap makes the insufficient gas error actionable without hiding unrelated errors',()=>{
  assert.match(swapErrorMessage(new Error('The total cost (gas * gas fee + value) of executing this transaction exceeds the balance of the account.'),'HYPE'),/Bridge test HYPE to Elysium/)
  assert.match(swapErrorMessage(new Error('insufficient funds for gas'),'USDC'),/even when swapping USDC/)
  assert.equal(swapErrorMessage(new Error('The quote expired.'),'HYPE'),'The quote expired.')
})

test('recovery only clears a hashless expired router call with no unresolved nonce', async () => {
  const {canClearExpiredTestSwap}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'))
  const {encodeFunctionData,parseAbi}=await import('viem')
  const address='0x1111111111111111111111111111111111111111'
  const abi=parseAbi([
    'function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline)',
    'function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline)',
  ])
  for(const [functionName,args] of [
    ['swapExactETHForTokens',[1n,[address,address],address,20n]],
    ['swapExactTokensForETH',[1n,1n,[address,address],address,20n]],
  ]) {
    const row={data:encodeFunctionData({abi,functionName,args}),value:'0'}
    assert.equal(canClearExpiredTestSwap(row,21n,1,1),true)
    assert.equal(canClearExpiredTestSwap(row,20n,1,1),false)
    assert.equal(canClearExpiredTestSwap(row,21n,1,2),false)
    assert.equal(canClearExpiredTestSwap({...row, hash:'0x'+'1'.repeat(64)},21n,1,1),false)
    assert.equal(canClearExpiredTestSwap({...row, data:'0xdeadbeef'},21n,1,1),false)
  }
})
