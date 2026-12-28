import type { Batch, Payee } from './payroll'
import {parseVaultPaymentAmount, vaultPaymentAssets, type VaultPaymentAsset} from './vault-payment-assets.ts'
import {sdkReceiveTag} from './hype-vault-tags.ts'

export function grant(batch:Batch,asset:VaultPaymentAsset,cap:string,minutes:number,now=Date.now(),clock=()=>performance.now()){
  if(!['HYPE','USDC'].includes(asset)||![5,15,30,60].includes(minutes)||batch.cancelled||!batch.id||
     !batch.rows.length||batch.rows.length>100||batch.rows.some(r=>r.hash||!sdkReceiveTag(r.destination)))
    throw Error('Use a new run with private inbox recipients only.')
  const rows=batch.rows.map(r=>({...r}))
  const decimals=vaultPaymentAssets[asset].decimals
  const [integer,fraction='']=cap.split('.')
  if(!/^\d{1,10}(\.\d+)?$/.test(cap)||fraction.length>decimals)throw Error('Enter a valid limit.')
  const limit=BigInt(integer+fraction.padEnd(decimals,'0'))
  const amounts=rows.map(r=>parseVaultPaymentAmount(r.amount,asset).units)
  const total=amounts.reduce((a,b)=>a+b,0n)
  if(total>limit)throw Error('This run exceeds your limit.')
  const start=clock(),ttl=minutes*60000,expires=now+ttl
  let revoked=false,started=false,index=0,spent=0n
  const open=()=>!revoked&&Date.now()>=now&&Date.now()<expires&&clock()-start<ttl
  function guard(){
    if(!open())throw Error('Agent permission ended.')
  }
  return {
    open,expires,revoke(){revoked=true},
    start(){
      guard()
      if(started)throw Error('Already requested.')
      started=true
    },
    reserve(i:number){
      guard()
      if(!started||i!==index||!rows[i]||spent+amounts[i]>limit)throw Error('Unexpected payment.')
      index++;spent+=amounts[i]
      const expected=rows[i]
      return (row:Payee)=>{
        guard()
        if(row.hash||expected.amount!==row.amount||expected.destination!==row.destination||expected.name!==row.name)
          throw Error('Approved payment changed.')
      }
    }
  }
}
