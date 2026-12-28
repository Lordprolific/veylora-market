import type { Provider } from './elysium-market-auth'
import { isolated } from './position-engine.js'
import { keccak256,toHex,verifyMessage,type Address,type Hex } from 'viem'

export const tag=(address:string)=>keccak256(toHex('veylora:defi:'+address.toLowerCase()))

// Wallets sign and send from their active account. Never silently substitute accounts[1].
export async function positionAccount(provider:Provider,mode:'read'|'connect'|'switch'='read'){
  if(mode==='switch'){
    try{
      await provider.request({method:'wallet_requestPermissions',params:[{eth_accounts:{}}]})
    }catch(error){
      if((error as {code?:number})?.code===4001)throw Error('Account selection cancelled.')
      throw Error('Switch accounts inside your wallet, return here and tap Refresh account.')
    }
  }
  const accounts=await provider.request({method:mode==='connect'?'eth_requestAccounts':'eth_accounts'})
  if(!Array.isArray(accounts)||!accounts.length)return undefined
  return isolated(accounts[0])
}

export async function verifyPositionAccount(provider:Provider,address:Address,primary:()=>string|null){
  const check=async()=>{
    if(await positionAccount(provider)!==address)throw Error('Active account changed. Refresh and verify again.')
    if(primary()===tag(address))throw Error('Switch to a different account in your wallet first.')
  }
  await check()
  const proof='VeyLora position account verification only. No spending permission.\n'+location.origin+'\n'+address+'\n'+crypto.randomUUID()
  const signature=await provider.request({method:'personal_sign',params:[toHex(proof),address]})
  if(typeof signature!=='string'||!/^0x[a-fA-F0-9]{130}$/.test(signature)||
    !await verifyMessage({address,message:proof,signature:signature as Hex}))throw Error('Could not verify account control.')
  await check()
}
