// Local EVM only. Install Ganache 7.9.2 separately and set NODE_PATH to its node_modules.
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import solc from 'solc'
import {createPublicClient, createWalletClient, custom, zeroAddress} from 'viem'
import {terms,feeCents} from '../src/lib/username-pricing.ts'
const ganache = createRequire(import.meta.url)('ganache')
const provider = ganache.provider({chain:{chainId:99901},logging:{quiet:true}})
const transport = custom(provider,{retryCount:0})
const reader = createPublicClient({transport,cacheTime:0})
const wallet = createWalletClient({transport})
const [alice,bob] = await wallet.getAddresses()
const treasury = '0x7133Be51e81D6c6727ae12ad00a843953cA693A6'
const source = readFileSync(new URL('../contracts/VeyLoraNames.sol',import.meta.url),'utf8') + `
contract Mock {
  mapping(address=>uint) public balanceOf;
  function transferFrom(address,address dest,uint amount) external returns(bool){balanceOf[dest]+=amount;return true;}
  function decimals() external pure returns(uint8){return 8;}
  int public price = 500;
  uint public timestamp = block.timestamp;
  function set(int p) external {price=p;timestamp=block.timestamp;}
  function latestRoundData() external view returns(uint80,int,uint,uint,uint80){return (1,price,0,timestamp,1);}
}`
const contracts = JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{Names:{content:source}},
 settings:{optimizer:{enabled:true},outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}}}))).contracts.Names
async function deploy(c,args) {
 const hash = await wallet.deployContract({chain:null,account:alice,abi:c.abi,bytecode:'0x'+c.evm.bytecode.object,args,gas:5000000n})
 const r = await reader.getTransactionReceipt({hash})
 assert.equal(r.status,'success')
 return {abi:c.abi,address:r.contractAddress}
}
const feed = await deploy(contracts.Mock,[])
const registry = await deploy(contracts.VeyLoraNames,[feed.address])
const read = (functionName,args=[],c=registry)=>reader.readContract({...c,functionName,args})
const send = async (functionName,args,account=alice,c=registry)=>{
 const hash = await wallet.writeContract({...c,functionName,args,account,chain:null,gas:4000000n})
 return (await reader.getTransactionReceipt({hash})).status
}
assert.equal(await read('treasury'),treasury)
const token = {address:await read('token'),abi:feed.abi}
await provider.request({method:'evm_setAccountCode',params:[token.address,'0x'+contracts.Mock.evm.deployedBytecode.object]})
for (const name of ['a','ab','abc','abcd','chief']) for(const [term] of terms)
 assert.equal(await read('cents',[name,term]),BigInt(feeCents(name,term)))
const cost = await read('quote',['chief',12])
assert.equal(cost,400000n*10n**18n)
const tag = 'veylorar2.'+'a'.repeat(1666)
const buy = (account,expiry=0n)=>send('purchase',['chief',12,expiry,cost,9999999999n,zeroAddress,tag],account)
assert.equal(await buy(alice),'success')
// Both wallets saw an empty lease before the first transaction landed.
assert.equal(await buy(bob),'reverted')
assert.equal((await read('leases',['chief']))[0].toLowerCase(),alice.toLowerCase())
assert.equal(await read('balanceOf',[treasury],token),cost)
const [,expiry] = await read('leases',['chief'])
assert.equal(await buy(bob,expiry),'reverted')
assert.equal(await buy(alice),'reverted')
assert.equal(await send('link',['chief',token.address,tag],bob),'reverted')
assert.equal(await send('link',['chief',token.address,tag]),'success')
assert.equal(await buy(alice,expiry),'success')
const [,end] = await read('leases',['chief'])
assert.equal(end,expiry+31536000n)
assert.equal(await read('balanceOf',[treasury],token),cost*2n)
assert.equal((await read('resolve',['chief',token.address]))[1],tag)
await provider.request({method:'evm_increaseTime',params:[63100000]})
await provider.request({method:'evm_mine',params:[]})
await assert.rejects(read('quote',['chief',12]))
await assert.rejects(read('resolve',['chief',zeroAddress]))
await send('set',[0n],alice,feed)
await assert.rejects(read('quote',['chief',12]))
await send('set',[600n],alice,feed)
assert.equal(await buy(bob,end),'reverted')
await send('set',[500n],alice,feed)
assert.equal(await buy(bob,end),'success')
await assert.rejects(read('resolve',['chief',token.address]))
await provider.disconnect()
console.log('Passed pricing, treasury, renewal, ownership, quote changes, expiry and tag isolation.')
