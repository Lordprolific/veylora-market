import {compileBaskets} from '../strategies/compile.mjs'
import {createPublicClient,createWalletClient,http,defineChain} from 'viem'
import assert from 'node:assert/strict'
const {basket,factory}=compileBaskets(),chain=defineChain({id:999,name:'isolated',nativeCurrency:{name:'Test',symbol:'T',decimals:18},rpcUrls:{default:{http:['http://127.0.0.1:8560']}}})
const opts={chain, pollingInterval:250,transport:http('http://127.0.0.1:8560')}
const c=createPublicClient(opts),w=createWalletClient(opts)
assert.equal((await c.request({method:"web3_clientVersion"})).toLowerCase().includes("anvil"),true)
const [account,other]=await w.getAddresses()
import {deployFactory} from '../strategies/client.mjs'
await assert.rejects(c.estimateGas({account,data:factory.bytecode+account.slice(2).padStart(64,'0')}),/pricing|revert/)
const {address:origin,helper}=await deployFactory(c,w,account,10n**18n)
assert.equal(await c.getCode({address:origin}),factory.runtime)
assert.equal((await c.readContract({address:origin,abi:factory.abi,functionName:'pricing'})).toLowerCase(),helper.address.toLowerCase())
const create=async account=>{const hash=await w.writeContract({account,address:origin,abi:factory.abi,functionName:'create'});const {logs}=await c.waitForTransactionReceipt({hash});const address='0x'+logs[0].topics[2].slice(-40);assert.equal((await c.readContract({address,abi:basket.abi,functionName:'owner'})).toLowerCase(),account.toLowerCase());return address}
const address=await create(account);assert.notEqual(address,await create(other))
assert.equal(await c.getCode({address}),basket.runtime)
const now=(await c.getBlock()).timestamp
for(const [caller,functionName,args,reason] of [
[other,'claim',[other],'owner'],[other,'withdrawCredit',[100n],'owner'],[other,'removeLiquidity',[],'owner'],
[account,'open',[[1n,1n,1n],now+100n,500n,2n,[0n,1n,1n],other],'minimum'],
[other,'pause',[],'owner'],[other,'exit',[true,true],'owner'],[other,'open',[[1n,1n,1n],now,500n,2n,[1n,1n,1n],other],'owner'],
[account,'open',[[1n,1n,1n],now-1n,500n,2n,[1n,1n,1n],other],'quote'],[account,'open',[[1n,1n,1n],now+301n,500n,2n,[1n,1n,1n],other],'quote'],
[account,'open',[[10000000001n,0n,0n],now+100n,500n,2n,[1n,1n,1n],other],'fund'],[other,'rebalance',[],'not due'],
[other,'hyperswapV3MintCallback',[1n,1n,'0x'],'callback'],[other,'hyperswapV3SwapCallback',[1n,-1n,'0x'],'callback']]){
await assert.rejects(c.simulateContract({address,account:caller,abi:basket.abi,functionName,args}),new RegExp(reason))
console.log('PASS',functionName,reason)}
