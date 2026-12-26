import { encodeAbiParameters, isHash, keccak256, parseAbiParameters, type Address, type Hex } from 'viem'

type Call={to:Address;value:bigint;data:Hex}
type Pending={digest:Hex;after:string;hash?:Hex}
type Receipt={from:Address;transactionHash:Hex;blockNumber:bigint;blockHash:Hex;status:'success'|'reverted'}
type Transaction={hash:Hex;from:Address;to:Address|null;input:Hex;value:bigint;blockHash:Hex|null;chainId?:number}
const schema=parseAbiParameters('uint256,address,address,uint256,bytes32')
export function fingerprint(owner:Address,call:Call){
  return keccak256(encodeAbiParameters(schema,[999n,owner,call.to,call.value,keccak256(call.data)]))
}
export function loadPending(store:Storage,key:string){
  const raw=store.getItem(key)
  if(raw===null)return null
  if(isHash(raw))return {hash:raw} // Earlier previews saved only a transaction hash.
  const row=JSON.parse(raw) as Pending
  if(!row||!isHash(row.digest)||!/^\d+$/.test(row.after)||(row.hash!==undefined&&!isHash(row.hash)))
    throw Error('Unable to read pending transaction. Check wallet activity before proceeding.')
  return row
}
export function savePending(store:Storage,key:string,row:Pending){
  const raw=JSON.stringify(row)
  store.setItem(key,raw)
  if(store.getItem(key)!==raw)throw Error('Unable to verify recovery storage.')
}
export function confirmPosition(store:Storage,key:string,owner:Address,requested:Hex,tx:Transaction,r:Receipt){
  const row=loadPending(store,key)
  if(!row||!tx.to||tx.hash!==requested||r.transactionHash!==requested||tx.blockHash!==r.blockHash||
    tx.from.toLowerCase()!==owner.toLowerCase()||r.from.toLowerCase()!==owner.toLowerCase()||
    (tx.chainId!==undefined&&tx.chainId!==999))throw Error('Unexpected transaction receipt.')
  if(!('digest' in row)){
    if(requested!==row.hash)throw Error('Unknown earlier transaction.')
    store.removeItem(key)
    return 'legacy'
  }
  if(r.blockNumber<=BigInt(row.after)||fingerprint(owner,{to:tx.to,value:tx.value,data:tx.input})!==row.digest)
    throw Error('Receipt does not match the reviewed action.')
  store.removeItem(key)
  return r.status
}
