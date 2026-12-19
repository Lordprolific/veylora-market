import { isReceiveTag } from '@gloamtrade/sdk'
import { formatUnits, type Hex } from 'viem'
import { sdkReceiveTag, veyloraReceiveTag } from './hype-vault-tags.ts'
import { parseVaultPaymentAmount, type VaultPaymentAsset, vaultPaymentAssets } from './vault-payment-assets.ts'

export type Payee = { name:string; amount:string; destination:string; hash?:Hex }
export type Plan = { id:string; rows:Payee[]; due:string; end:string; frequency:'once'|'weekly'|'fortnightly'|'monthly'; cap:string; anchor:number }
export type Batch = { id:string; due:string; rows:Payee[]; cancelled?:boolean }
export type Book = { batches:Batch[]; plans:Plan[] }
export type Change = {save:Plan} | {start:string;due:string} | {remove:string} | {cancel:string}
export const today = () => new Date().toISOString().slice(0,10)
export function units(value:string,asset:VaultPaymentAsset) {
  return parseVaultPaymentAmount(value,asset).units
}
export function total(rows:Payee[],asset:VaultPaymentAsset) {
  return formatUnits(rows.reduce((t,r)=>t+units(r.amount,asset),0n),vaultPaymentAssets[asset].decimals)
}
function fields(line:string) {
  const cells:string[]=[]
  let rest=line
  for (;;) {
    const match=/^\s*(?:"((?:[^"]|"")*)"|([^",]*))\s*(,|$)/.exec(rest)
    if(!match || cells.length>=3) throw Error('Expected three CSV columns.')
    cells.push((match[1]?.replace(/""/g,'"')??match[2]).trim())
    if(!match[3]) break
    rest=rest.slice(match[0].length)
  }
  if(cells.length!==3) throw Error('Expected name, amount and destination.')
  return cells
}
export function payrollTemplate(asset:VaultPaymentAsset){
  const amounts=asset==='USDC'?['50','100','75']:['0.01','0.02','0.015']
  return ['name,amount,destination',
    'EXAMPLE - Daniel,'+amounts[0]+',LINK',
    'EXAMPLE - Sarah,'+amounts[1]+',PASTE_RECEIVE_TAG_HERE',
    'EXAMPLE - Michael,'+amounts[2]+',LINK',''].join('\r\n')
}
export function parsePayroll(csv:string,asset:VaultPaymentAsset):Payee[] {
  if(csv.length>400000) throw Error('Split this file into smaller batches.')
  const [header,...lines]=csv.trim().split(/\r?\n/)
  if(fields(header).join(',').toLowerCase()!=='name,amount,destination') throw Error('Use the template header.')
  if(!lines.length || lines.length>100) throw Error('Include 1 to 100 recipients.')
  const seen=new Set<string>()
  return lines.map((line,i)=>{
    try {
      const [name,value,dest]=fields(line)
      if(/^example\s*-/i.test(name)||dest==='PASTE_RECEIVE_TAG_HERE')throw Error('Replace or delete every example row before review.')
      if(!/^[\p{L}\p{N}][\p{L}\p{N} .,'_()-]{0,63}$/u.test(name)) throw Error('Use a short name or employee ID.')
      const tag=sdkReceiveTag(dest)
      if(dest!=='LINK' && (!tag || !isReceiveTag(tag))) throw Error('Provide a valid receive tag or explicitly enter LINK.')
      const key=name.normalize('NFKC').toLowerCase()
      if(seen.has(key)|| (tag && seen.has(tag))) throw Error('Duplicate name or receive tag.')
      seen.add(key)
      if(tag) seen.add(tag)
      return {name,amount:parseVaultPaymentAmount(value,asset).canonical,destination:tag?veyloraReceiveTag(tag):'LINK'}
    } catch(e) {throw Error('Row '+(i+2)+'. '+(e as Error).message)}
  })
}
export function nextDate(p:Plan) {
  const date=new Date(p.due+'T00:00:00Z')
  if(p.frequency==='monthly'){
    date.setUTCMonth(date.getUTCMonth()+2,0)
    date.setUTCDate(Math.min(p.anchor,date.getUTCDate()))
  } else date.setUTCDate(date.getUTCDate()+(p.frequency==='weekly'?7:14))
  return date.toISOString().slice(0,10)
}
export const unfinished=(b:Batch)=>!b.cancelled && b.rows.some(r=>!r.hash)
function checkCap(p:Plan,asset:VaultPaymentAsset){
  const decimals=vaultPaymentAssets[asset].decimals
  const [whole,fraction='']=p.cap.split('.')
  if(!/^\d{1,10}(\.\d+)?$/.test(p.cap)||fraction.length>decimals ||
    BigInt(whole+fraction.padEnd(decimals,'0'))<p.rows.reduce((v,r)=>v+units(r.amount,asset),0n)) throw Error('Set a valid cap covering this payroll.')
}
export function updateBook(book:Book,change:Change,asset:VaultPaymentAsset,now=today()) {
  if('save' in change){
    const p=change.save
    for(const value of [p.due,p.end]) if(!/^\d{4}-\d\d-\d\d$/.test(value)||new Date(value).toISOString().slice(0,10)!==value) throw Error('Invalid schedule date.')
    if(p.due<now||p.end<p.due||!p.rows.length||p.rows.some(r=>r.hash)||book.plans.some(a=>a.id===p.id)||book.batches.some(b=>b.id.startsWith(p.id+':'))) throw Error('Check the dates and refresh before saving.')
    checkCap(p,asset)
    book.plans.push(p)
  }else if('remove' in change) book.plans=book.plans.filter(p=>p.id!==change.remove)
  else if('cancel' in change){
    const b=book.batches.find(b=>b.id===change.cancel)
    if(b && unfinished(b)) b.cancelled=true
  }else{
    const p=book.plans.find(p=>p.id===change.start)
    if(!p||p.due!==change.due||p.due>now||now>p.end||book.batches.some(unfinished)) throw Error('Refresh and review your current payroll first.')
    checkCap(p,asset)
    book.batches.unshift({id:p.id+':'+p.due,due:p.due,rows:structuredClone(p.rows)})
    if(p.frequency==='once') book.plans=book.plans.filter(a=>a!==p)
    else {
      do {p.due=nextDate(p)} while(p.due<=now)
      if(p.due>p.end) book.plans=book.plans.filter(a=>a!==p)
    }
  }
}
export function nextRow(book:Book|undefined,id:string,index:number) {
  const b=book?.batches.find(b=>b.id===id)
  if(!b||!unfinished(b)||index<0||index!==b.rows.findIndex(r=>!r.hash)) throw Error('This payroll has changed. Refresh before continuing.')
  return b.rows[index]
}
export function canFund(rows:Payee[],balances:string[],asset:VaultPaymentAsset){
  const notes=balances.map(n=>BigInt(n))
  for(const row of rows.filter(r=>!r.hash)){
    const amount=units(row.amount,asset)
    notes.sort((a,b)=>a<b?-1:a>b?1:0)
    const index=notes.findIndex(n=>n>=amount)
    if(index<0) return false
    notes[index]-=amount
  }
  return true
}
export function report(batch:Batch,asset:VaultPaymentAsset) {
  return ['name,amount,asset,delivery,status,transaction',...batch.rows.map(r=>[
    '"'+r.name+'"',r.amount,asset,r.destination==='LINK'?'link':'inbox',r.hash?'confirmed':batch.cancelled?'cancelled':'unconfirmed',r.hash??''
  ].join(','))].join('\r\n')
}
