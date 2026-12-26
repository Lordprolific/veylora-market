import { parseUnits,formatUnits } from 'viem'
export const wad=10n**18n
export function units(value:string,digits:number){
  if(!/^\d{1,12}(\.\d+)?$/.test(value)||(value.split('.')[1]?.length??0)>digits)return null
  const v=parseUnits(value,digits)
  return v>0n?v:null
}
export function show(v:bigint,digits=18){
  if(v>0n&&digits>8&&v<10n**BigInt(digits-8))return '<0.00000001'
  return formatUnits(v,digits).replace(/(\.\d{8})\d+$/,'$1').replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'')
}
export function convert(amount:bigint,sqrt:bigint,hypeFirst:boolean){
  if(sqrt<=0n||amount<=0n)throw Error('Invalid pool rate')
  const ratio=sqrt*sqrt, scale=1n<<192n
  return hypeFirst?amount*ratio/scale:amount*scale/ratio
}
export function rates(deposits:bigint,debt:bigint,base:bigint,slope:bigint){
  if(deposits<0n||debt<0n||base<0n||slope<0n||debt>deposits)throw Error('Invalid market')
  const utilization=deposits?debt*10000n/deposits:0n
  const borrow=base+utilization*slope/10000n
  return {utilization,borrow,supply:borrow*utilization*9000n/100000000n}
}
export function kinRates(perSecond:bigint,supplied:bigint,borrowed:bigint,fee:bigint){
  const annual=perSecond*31536000n
  const lender=supplied?annual*borrowed*(wad-fee)/(supplied*wad):0n
  const display=(rate:bigint)=>(rate*10000n+wad/2n)/wad
  return {borrow:display(annual),supply:display(lender),annual,lender}
}
export const projected=(amount:bigint,annual:bigint,days:number)=>amount*annual*BigInt(days)/(365n*wad)
export const interest=(amount:bigint,bps:bigint,days:number)=>amount*bps*BigInt(days)/3650000n
export function limit(collateral:bigint,price:bigint,bps:bigint){
  if(price<=0n||bps<=0n||bps>10000n)throw Error('Invalid price or ratio')
  return collateral*price*1000000n/(wad*wad)*bps/10000n
}
