import {compileBaskets} from '../strategies/compile.mjs'
import {createPublicClient,createWalletClient,http,defineChain} from 'viem'
import assert from 'node:assert/strict'
const {basket,factory,pricing}=compileBaskets(),chain=defineChain({id:999,name:'isolated',nativeCurrency:{name:'Test',symbol:'T',decimals:18},rpcUrls:{default:{http:['http://127.0.0.1:8561']}}})
const opts={chain, pollingInterval:250,transport:http('http://127.0.0.1:8561')}
const c=createPublicClient(opts),w=createWalletClient(opts)
assert.equal((await c.request({method:"web3_clientVersion"})).toLowerCase().includes("anvil"),true)
const [account,other]=await w.getAddresses()
import {deployFactory} from '../strategies/client.mjs'
const {address:origin}=await deployFactory(c,w,account,10n**18n)
assert.equal(await c.getCode({address:origin}),factory.runtime)
const items=new Map()
globalThis.localStorage={getItem:k=>items.get(k)??null,setItem:(k,v)=>items.set(k,v),removeItem:k=>items.delete(k)}
let selected=account, reject=false
const provider={async request({method,params}){
 if(method==='eth_accounts')return [selected]
 if(method==='eth_chainId')return '0x3e7'
 if(method==='eth_sendTransaction'){
  if(reject)throw Error('Rejected')
  const [tx]=params
  assert.equal(tx.from,account)
  assert(BigInt(tx.gas)<=3000000n);return c.request({method,params:[tx]})
 }
 throw Error(method)
}}
const config={factory:origin,registry:factory,pricingRuntime:pricing.runtime,basket,keeper:other,enable:true}
const api=session(provider,account,config,c)
assert.equal((await api.discover()).count,0n)
await assert.rejects(session(provider,account,{...config,enable:false},c).create(),/disabled/)
selected=other
await assert.rejects(api.create(),/Reconnect/)
selected=account
reject=true
await assert.rejects(api.create(),/Rejected/)
assert.equal(api.pending(),null)
reject=false
await api.create()
import solc from 'solc'
import {session} from '../src/lib/basket-wallet.ts'
const source=`pragma solidity 0.8.24;
struct M {address loan; address collateral; address oracle; address irm; uint lltv;}
contract Mock {
mapping(address=>uint) public balanceOf;
function mint(address a,uint n)external{balanceOf[a]+=n;}
mapping(address=>mapping(address=>uint)) public allowance; function approve(address to,uint amount)external returns(bool){allowance[msg.sender][to]=amount;return true;}
function transfer(address a,uint n)external returns(bool){balanceOf[msg.sender]-=n;balanceOf[a]+=n;return true;}
function transferFrom(address f,address a,uint n)external returns(bool){allowance[f][msg.sender]-=n;balanceOf[f]-=n;balanceOf[a]+=n;return true;}
function idToMarketParams(bytes32)external pure returns(M memory){return abi.decode(hex"000000000000000000000000b88339cb7199b77e23db6e890353e22632ba630f000000000000000000000000fd739d4e423301ce9385c1fb8850539d657c296d0000000000000000000000003939328b1ca39683ef2c5efbbed14798f58c5283000000000000000000000000d4a426f010986dcad727e8dd6eed44ca4a9b74830000000000000000000000000000000000000000000000000aaf96eb9d0d0000",(M));}
function supply(M calldata m,uint n,uint,address a,bytes calldata)external returns(uint,uint){Mock(m.loan).transferFrom(a,address(this),n);balanceOf[a]+=n;return(n,n);}
function withdraw(M calldata m,uint n,uint s,address a,address r)external returns(uint,uint){n+=s;balanceOf[a]-=n;Mock(m.loan).transfer(r,n);return(n,n);}
function position(bytes32,address a)external view returns(uint,uint128,uint128){return(balanceOf[a],0,0);}
function market(bytes32)external pure returns(uint128,uint128,uint128,uint128,uint128,uint128){return(1999999,1000000,0,0,0,0);}
}`
const mock=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{'m.sol':{content:source}},settings:{outputSelection:{'*':{'*':['abi','evm.deployedBytecode.object']}}}}))).contracts['m.sol'].Mock
const token='0xb88339cb7199b77e23db6e890353e22632ba630f'
for(const addr of [token,'0x68e37de8d93d3496ae143f2e900490f6280c57cd','0x5555555555555555555555555555555555555555','0xfd739d4e423301ce9385c1fb8850539d657c296d'])await c.request({method:'anvil_setCode',params:[addr,'0x'+mock.evm.deployedBytecode.object]})
const {address}=await api.discover()
const tx=async(functionName,args=[],from=account)=>{const t=functionName==='mint'?{address:token,abi:mock.abi}:{address,abi:basket.abi};await c.simulateContract({...t,functionName,args,account:from});const hash=await w.writeContract({...t,functionName,args,account:from,gas:3000000n});assert.equal((await c.waitForTransactionReceipt({hash})).status,'success')}
const read=functionName=>c.readContract({address,abi:basket.abi,functionName})
await tx('mint',[account,900000000n])
const amounts=[900000000n,0n,0n]
await assert.rejects(api.deposit(0n,address,amounts,true),/Approve/)
await api.approve(0n,address,amounts)
await api.approve(0n,address)
assert.equal((await api.discover()).allowance,0n)
await api.approve(0n,address,amounts)
await api.deposit(0n,address,amounts,true)
assert.equal((await api.discover()).allowance,0n)
console.log('Wallet selection, rejection, create, approval, revoke, quote and deposit passed')
for(let i=0;i<6;i++){
 await tx('mint',[address,200000000n])
 assert.equal(await read('due'),false)
 await c.request({method:'evm_increaseTime',params:[86401]})
 await c.request({method:'evm_mine',params:[]})
 assert.equal(await read('due'),true)
 await assert.rejects(c.simulateContract({address,abi:basket.abi,functionName:'rebalance',account:(await w.getAddresses())[2]}),/operator/)
 await tx('rebalance',[],other)
 assert.equal(await read('remaining'),BigInt(5-i))
 console.log('day',i+1,'pass')
}
await api.manage(0n,address,'pause')
await api.manage(0n,address,'withdrawCredit',100000000n)
await api.manage(0n,address,'exit')
assert.equal(await c.readContract({address:token,abi:mock.abi,functionName:'balanceOf',args:[account]}),2100000000n)
console.log('owner exit PASS')
