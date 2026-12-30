import {useState} from 'react'
import {createPublicClient, http, getAddress, formatEther,toHex,keccak256,type Address,type Hex} from 'viem'
import type {Provider} from './lib/basket-wallet'
declare const __FACTORY_SETUP__:{bytecode:Hex,runtime:Hex}|null
const client=createPublicClient({transport:http('https://rpc.hyperliquid.xyz/evm'),cacheTime:0})
export default function BasketDeploy({provider}:{provider?:Provider}){
 const [info,set]=useState<{from:Address,limit:bigint}|null>(null)
 const [message,report]=useState('')
 const [busy,lock]=useState(false)
 const artifact=__FACTORY_SETUP__
 if(!artifact)return null
 async function run(action:'connect'|'sign'|'check'){
   if(!provider||!artifact||busy)return
   lock(true)
   try{
     const data=artifact.bytecode
     const key='veylora:factory:999:'+keccak256(data)
     let hash=localStorage.getItem(key) as Hex|null
     if(action==='connect')await provider.request({method:'eth_requestAccounts'})
     const accounts=await provider.request({method:'eth_accounts'})
     if(!Array.isArray(accounts)||!accounts.length)throw Error('Connect your deployment account.')
     const from=getAddress(accounts[0])
     if(action==='connect'&&await provider.request({method:'eth_chainId'})!=='0x3e7')await provider.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x3e7'}]})
     if(await provider.request({method:'eth_chainId'})!=='0x3e7'||await client.getChainId()!==999)throw Error('Select HyperEVM mainnet.')
     if(!hash){
       if(action==='check')throw Error('No saved transaction on this device.')
       const [units,gasPrice,balance]=await Promise.all([client.estimateGas({account:from,data}),client.getGasPrice(),client.getBalance({address:from})])
       const gas=units*12n/10n,limit=gas*gasPrice
       if(action==='connect'||info?.from!==from||limit>info.limit){
         set({from,limit})
         report('Balance '+formatEther(balance)+' HYPE. Review the account and gas limit before signing.')
         return
       }
       if(balance<limit||limit>1000000000000000n)throw Error('Insufficient HYPE or estimated gas exceeds the 0.001 HYPE safety cap.')
       if(!window.confirm('Deploy the basket factory on HyperEVM mainnet? This spends real HYPE for gas.'))return
       set(null)
       const reply=await provider.request({method:'eth_sendTransaction',params:[{from,chainId:'0x3e7',data,value:'0x0',gas:toHex(gas),gasPrice:toHex(gasPrice)}]})
       if(typeof reply!=='string'||!/^0x[0-9a-f]{64}$/i.test(reply))throw Error('Check wallet history before retrying.')
       hash=reply as Hex
       report('Pending '+hash)
       localStorage.setItem(key,hash)
     }
     const receipt=await client.waitForTransactionReceipt({hash,confirmations:2,timeout:90000})
     const address=receipt.contractAddress
     if(receipt.status==='reverted'){localStorage.removeItem(key);throw Error('Deployment reverted. Check wallet history.')}
     if(!address||getAddress(receipt.from)!==from||await client.getCode({address})!==artifact.runtime)throw Error('Factory verification failed. Do not fund.')
     set(null)
     report('Verified factory '+address+' · Transaction '+hash)
   }catch(e){report((e as Error).message.slice(0,240))}finally{lock(false)}
 }
 return <section className="vy-dash-panel vs-plan" style={{overflowWrap:'anywhere'}}>
  <h2>Deploy basket factory</h2>
  <p>HyperEVM mainnet · Chain 999 · Real HYPE gas. This creates an empty factory. No token approval or transfer is required.</p>
  <p>Creation code hash · {keccak256(artifact.bytecode)}</p>
  {!provider&&<p>Open this link in your wallet browser and select OKX above.</p>}
  <div className="vs-buttons">
   <button disabled={!provider||busy} onClick={()=>run('connect')}>Connect and estimate</button>
   <button disabled={!provider||busy} onClick={()=>run('check')}>Check deployment</button>
  </div>
  {info&&<><p>From {info.from} · Estimated gas budget {formatEther(info.limit)} HYPE. Check the final fee in your wallet.</p>
   <button className="vs-primary" disabled={busy} onClick={()=>run('sign')}>Review deployment in wallet</button></>}
  <p role="status">{message}</p>
 </section>
}
