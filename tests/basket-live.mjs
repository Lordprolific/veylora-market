// Opt-in, read-only. Runs the actual factory and basket bytecode under eth_call.
import {compileBaskets} from '../strategies/compile.mjs'
import {encodeFunctionData,decodeFunctionResult,toHex} from 'viem'
import assert from 'node:assert/strict'
import {promisify} from 'node:util'
import {execFile} from 'node:child_process'
const {preview,factory,pricing}=compileBaskets()
const to='0x0000000000000000000000000000000000012a90'
const fac='0x0000000000000000000000000000000000012a92'
const helper='0x0000000000000000000000000000000000012a93'
const stateDiff={[toHex(0,{size:32})]:toHex(BigInt(helper),{size:32})}
const balance=toHex(10000n*10n**18n)
async function call(functionName,args,overrides={}){
 const data=encodeFunctionData({abi:preview.abi,functionName,args})
 const body=JSON.stringify({jsonrpc:'2.0',method:'eth_call',id:1,params:[{to,from:'0x0000000000000000000000000000000000012a91',data},'latest',{[to]:{code:preview.runtime,balance,stateDiff},[fac]:{code:factory.runtime,stateDiff},[helper]:{code:pricing.runtime},...overrides}]})
 const {stdout}=await promisify(execFile)('curl',['-fsS','--max-time','60','-H','content-type: application/json','--data',body,'https://rpc.hyperliquid.xyz/evm'])
 const result=JSON.parse(stdout)
 if(result.error)throw Error(result.error.message)
 return decodeFunctionResult({abi:preview.abi,functionName,data:result.result})
}
await Promise.all([
 call('testFactory',[fac]).then(ok=>{assert.equal(ok,true);console.log('factory, entry rollback, partial credit withdrawal, isolated LP removal and owner claims passed')}),
 ...[[400,300,200,200,true],[400,300,200,1,false],[0,0,100,100,true],[100,0,0,100,true],[0,100,0,100,true]].map(async ([l,k,p,t,moved])=>{
 const result=await call('demo',[[l,k,p].map(x=>BigInt(x)*1000000n),500n,BigInt(t)*1000000n])
 assert.equal(result[5],moved)
 console.log('pass',l,k,p,t,moved)
 })])

// Override only the feed in a disposable call to prove each breaker rejects the trade.
const usdc='0x4C89968338b75551243C99B452c84a01888282fD'
const khype='0xF2448DC04B1d3f1767D6f7C03da8a3933bdDD697'
const solc=(await import('solc')).default
const content=`pragma solidity 0.8.24;
contract Feed {
    int256 public price;
    uint256 public age;
    function decimals() public pure returns(uint8){return 8;}
    function latestRoundData() public view returns(uint80,int256,uint256,uint256,uint80){
        return (1,price,block.timestamp-age,block.timestamp-age,1);
    }
}`
const code='0x'+JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{'Feed.sol':{content}},settings:{evmVersion:'paris',outputSelection:{'*':{'*':['evm.deployedBytecode.object']}}}}))).contracts['Feed.sol'].Feed.evm.deployedBytecode.object
const word=n=>toHex(n,{size:32})
for(const [feed,price,age,reason] of [[usdc,95000000,1,/USDC peg/],[usdc,100000000,86401,/invalid feed/],[khype,1,1,/oracle deviation/],[khype,6000000000,21601,/invalid feed/]]){
 const state={[word(0)]:word(price),[word(1)]:word(age)}
 await assert.rejects(call('demo',[[0n,100000000n,0n],500n,0n],{[feed]:{code,state}}),reason)
 console.log('blocked',feed,age,reason)
}

// A stale USD reading cannot set the trade price. A live protocol rate is mandatory.
const oldFeed={[khype]:{code,state:{[word(0)]:word(1),[word(1)]:word(3601)}}}
await call('demo',[[0n,100000000n,0n],500n,0n],oldFeed)
await assert.rejects(call('demo',[[0n,100000000n,0n],500n,0n],{...oldFeed,
 '0x9209648Ec9D448EF57116B73A2f081835643dc7A':{code:'0x600060005260206000f3'}}),/invalid rate/)
console.log('bounded outage and invalid accountant checks passed')
