// Run against a disposable local Anvil node only. No private keys or external RPCs.
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {createPublicClient,createWalletClient,http,keccak256,defineChain,parseAbi} from 'viem'
import {generateReceiveKey,sealToReceiveTag,openSealedTicket} from '@gloamtrade/sdk'
import {nameClient,assertDestination} from '../src/lib/vault-names.ts'
import {veyloraReceiveTag,sdkReceiveTag} from '../src/lib/hype-vault-tags.ts'
const solc=createRequire(import.meta.url)('solc')
const url='http://127.0.0.1:8892'
const chain=defineChain({id:99901,name:'Local',nativeCurrency:{name:'HYPE',symbol:'HYPE',decimals:18},rpcUrls:{default:{http:[url]}}})
const transport=http(url)
const api=createPublicClient({chain,transport,pollingInterval:130})
assert.match(await api.request({method:'web3_clientVersion'}),/anvil/i)
assert.equal(await api.getChainId(),chain.id)
const [account,treasury,other]=await api.request({method:'eth_accounts'})
const wallet=createWalletClient({account,chain,transport})
const content=readFileSync(new URL('./VeyLoraNames.sol',import.meta.url),'utf8')+`
contract TestToken {
 uint8 public constant decimals=6;
 mapping(address=>uint) public balanceOf;
 mapping(address=>mapping(address=>uint)) public allowance;
 constructor(){balanceOf[msg.sender]=1000000000;}
 function approve(address dest,uint n) external returns(bool){allowance[msg.sender][dest]=n;return true;}
 function transferFrom(address a,address b,uint n) external returns(bool){allowance[a][msg.sender]-=n;balanceOf[a]-=n;balanceOf[b]+=n;return true;}
}`
const out=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{'test.sol':{content}},settings:{optimizer:{enabled:true,runs:200},outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}}})))
assert.ok(out.contracts, JSON.stringify(out.errors))
async function deploy(id,args){
 const {abi,evm}=out.contracts['test.sol'][id]
 const hash=await wallet.deployContract({abi,bytecode:'0x'+evm.bytecode.object,args})
 const r=await api.waitForTransactionReceipt({hash})
 assert.equal(r.status,'success')
 return r.contractAddress
}
const currency=await deploy('TestToken',[])
const registry=await deploy('VeyLoraNames',[currency,treasury,1000000n])
const deployment={registry,runtime:keccak256(await api.getCode({address:registry})),currency,treasury,unit:1000000n,decimals:6,symbol:'TEST'}
const provider={request:p=>api.request(p)}
function client(asset,user=account){return nameClient(user,provider,asset,async()=>{},deployment,transport)}
const h=client('HYPE'),u=client('USDC'),stranger=client('HYPE',other)
const key=await generateReceiveKey({postQuantum:true})
const tag=veyloraReceiveTag(key.tag), second=veyloraReceiveTag((await generateReceiveKey({postQuantum:true})).tag)
const q=await h.quote('@Alice',6,tag)
assert.equal(q.fee,2506250n)
const run=async(client,q)=>client.checkout(q,console.log)
const r=await run(h,q)
const dest=await stranger.resolve('alice')
assert.equal(dest.tag,tag)
const sealed=await sealToReceiveTag('local-test',sdkReceiveTag(dest.tag))
assert.equal(await openSealedTicket(sealed,key),'local-test')
await assert.rejects(u.resolve('alice'))
await assert.rejects(stranger.quote('alice',12,second))
await assert.rejects(run(h,q))
await run(u,await u.quote('alice',12,second,true))
assert.equal((await u.resolve('alice')).tag,second)
const changed=await h.resolve("alice");assert.throws(()=>assertDestination(dest,changed))
const renewed=await run(h,await h.quote('alice',24,tag))
assert.equal(renewed.expiry-r.expiry,730n*86400n)
const balance=await api.readContract({abi:parseAbi(['function balanceOf(address) view returns(uint256)']),address:currency,functionName:'balanceOf',args:[treasury]})
assert.equal(balance,12531250n)
async function advance(seconds){
 await api.request({method:'evm_increaseTime',params:[seconds]});await api.request({method:'evm_mine',params:[]})
}
const read=()=>api.readContract({abi:out.contracts['test.sol'].VeyLoraNames.abi,address:registry,functionName:'lookup',args:['alice',false]})
await advance(913*86400)
assert.equal((await read())[3],'')
const available=()=>api.simulateContract({account:other,abi:out.contracts['test.sol'].VeyLoraNames.abi,address:registry,functionName:'register',args:['alice',6,false,second,'0x'+'00'.repeat(32)]})
await assert.rejects(available(),/Taken/)
await advance(31*86400)
await assert.rejects(available(),/Commit/)
console.log('PASS real SDK key + encrypted delivery, registration, duplicate, ownership, asset isolation, linking, renewal, treasury, expiry and grace')
