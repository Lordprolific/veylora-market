import { encodeAbiParameters,encodeFunctionData,erc20Abi,getAddress,isAddress,keccak256,parseAbi,parseAbiParameters,toHex,zeroAddress,type Address,type Hex } from 'viem'
import { units } from './market-math.ts'
import type { Provider } from './elysium-market-auth'
import type { Planner } from './vault-series'

// HyperEVM only. Never infer addresses from a quote or user-supplied calldata.
export const manager='0x393d0b87ed38fc779fd9611144ae649ba6082109'
export const blue='0x68e37de8d93d3496ae143f2e900490f6280c57cd'
export const usdc='0xb88339cb7199b77e23db6e890353e22632ba630f'
export const khype='0xfd739d4e423301ce9385c1fb8850539d657c296d'
export const oracle='0x3939328b1ca39683ef2c5efbbed14798f58c5283'
export const irm='0xd4a426f010986dcad727e8dd6eed44ca4a9b7483'
export const params=[usdc,khype,oracle,irm,770000000000000000n] as const
export const id='0x96c47d3797394dd25e33f814216793a89d2e6edcc54d1dac3ab4c2b2d82a73b9'
export function verifyMarket(p:readonly [Address,Address,Address,Address,bigint]){
  if(keccak256(encodeAbiParameters(parseAbiParameters('address,address,address,address,uint256'),p))!==id)throw Error('Unexpected lending market.')
}
export const abi=parseAbi([
  'function stake() payable','function queueWithdrawal(uint256)','function confirmWithdrawal(uint256)',
  'function price() view returns (uint256)',
  'function idToMarketParams(bytes32) view returns (address,address,address,address,uint256)',
  'function market(bytes32) view returns (uint128,uint128,uint128,uint128,uint128,uint128)',
  'function position(bytes32,address) view returns (uint256,uint128,uint128)',
  'function borrowRateView((address,address,address,address,uint256),(uint128,uint128,uint128,uint128,uint128,uint128)) view returns (uint256)',
  'function supply((address,address,address,address,uint256),uint256,uint256,address,bytes)',
  'function withdraw((address,address,address,address,uint256),uint256,uint256,address,address)',
  'function supplyCollateral((address,address,address,address,uint256),uint256,address,bytes)',
  'function withdrawCollateral((address,address,address,address,uint256),uint256,address,address)',
  'function borrow((address,address,address,address,uint256),uint256,uint256,address,address)',
  'function repay((address,address,address,address,uint256),uint256,uint256,address,bytes)'
])
export const groups={
  stake:['stake','queue','claim'],lend:['supply','withdraw','withdrawAll'],
  borrow:['collateral','borrow','repay','repayAll','release']
} as const satisfies Record<Planner,readonly string[]>
export type Action=typeof groups[Planner][number]
export const labels:Record<Action,string>={stake:'Stake HYPE',queue:'Queue unstaking',claim:'Claim HYPE',supply:'Lend USDC',withdraw:'Withdraw USDC',withdrawAll:'Withdraw all',collateral:'Add collateral',borrow:'Borrow USDC',repay:'Repay USDC',repayAll:'Repay all',release:'Release collateral'}
export type Position={account:Address;hype:bigint;stable:bigint;receipt:bigint;supplied:bigint;debt:bigint;collateral:bigint;supplyShares:bigint;debtShares:bigint;room:bigint;price:bigint}
export const assetOf=(a:Action)=>a==='stake'||a==='claim'?'HYPE':['queue','collateral','release'].includes(a)?'kHYPE':'USDC'
export const whole=(a:Action)=>a==='repayAll'||a==='withdrawAll'
export const cap=(collateral:bigint,price:bigint)=>collateral*price/10n**36n*60n/100n
export function sharesValue(shares:bigint,assets:bigint,total:bigint,up:boolean){
  const d=total+1000000n
  return (shares*(assets+1n)+(up?d-1n:0n))/d
}
export function isolated(address:unknown,primary?:string|null):Address{
  if(typeof address!=='string'||!isAddress(address)||address.toLowerCase()===zeroAddress||address.toLowerCase()===primary?.toLowerCase())throw Error('Choose a separate account you control.')
  return getAddress(address)
}
export type Step={to:Address;data:Hex;value:bigint;title:string;amount:bigint;token:string;approval?:boolean}
export function plan(a:Action,input:string,p:Position,allowance:bigint,reviewedApproval?:bigint):Step{
  const owner=isolated(p.account)
  const token=assetOf(a)
  const n=a==='claim'?(/^\d{1,24}$/.test(input)?BigInt(input):null):a==='repayAll'?p.debt:a==='withdrawAll'?p.supplied:units(input,token==='USDC'?6:18)
  if(n===null||(!n&&a!=='claim'))throw Error('Enter a valid amount or request ID.')
  const step=(to:Address,data:Hex,value=0n):Step=>({to,data,value,amount:n,token,title:labels[a]})
  if(a==='claim')return step(manager,encodeFunctionData({abi,functionName:'confirmWithdrawal',args:[n]}))
  if(a==='stake'){
    if(n>=p.hype)throw Error('Keep HYPE available for gas.')
    return step(manager,encodeFunctionData({abi,functionName:'stake'}),n)
  }
  if(a==='queue'||a==='collateral'||a==='supply'||a==='repay'||a==='repayAll'){
    const stable=token==='USDC'
    if(a==='repay'&&n>p.debt)throw Error('Use Repay all to close your loan.')
    // Share-based repayment includes a small, explicit interest allowance.
    const ceiling=n+(n+999n)/1000n
    const approval=a==='repayAll'?(reviewedApproval&&reviewedApproval>=n&&reviewedApproval<=ceiling?reviewedApproval:ceiling):n
    if((allowance>=n?n:approval)>(stable?p.stable:p.receipt))throw Error('Insufficient balance, including any repayment buffer.')
    if(allowance<n||a==='repayAll'&&(allowance===n||allowance>ceiling)){
      const spender=a==='queue'?manager:blue
      const amount=allowance?0n:approval
      return {...step(stable?usdc:khype,encodeFunctionData({abi:erc20Abi,functionName:'approve',args:[spender,amount]})),amount,approval:true,title:allowance?'Reset allowance':'Approve '+token}
    }
  }
  switch(a){
    case 'queue': return step(manager,encodeFunctionData({abi,functionName:'queueWithdrawal',args:[n]}))
    case 'supply':return step(blue,encodeFunctionData({abi,functionName:'supply',args:[params,n,0n,owner,'0x']}))
    case 'withdraw':
    case 'withdrawAll':
      if(n>p.supplied||n>p.room)throw Error('Withdrawal exceeds the position or available liquidity.')
      return step(blue,encodeFunctionData({abi,functionName:'withdraw',args:[params,a==='withdraw'?n:0n,a==='withdraw'?0n:p.supplyShares,owner,owner]}))
    case 'collateral':return step(blue,encodeFunctionData({abi,functionName:'supplyCollateral',args:[params,n,owner,'0x']}))
    case 'release':
      if(n>p.collateral||p.debt>cap(p.collateral-n,p.price))throw Error('Repay debt first or release less collateral.')
      return step(blue,encodeFunctionData({abi,functionName:'withdrawCollateral',args:[params,n,owner,owner]}))
    case 'borrow':
      if(n>p.room||!p.price||p.debt+n>cap(p.collateral,p.price))throw Error('Insufficient market liquidity or above the 60% borrowing limit.')
      return step(blue,encodeFunctionData({abi,functionName:'borrow',args:[params,n,0n,owner,owner]}))
    case 'repay':
    case 'repayAll':return step(blue,encodeFunctionData({abi,functionName:'repay',args:[params,a==='repay'?n:0n,a==='repay'?0n:p.debtShares,owner,'0x']}))
    default:throw Error('Unknown action.')
  }
}
export async function assertSigner(provider:Provider,owner:Address){
  const accounts=await provider.request({method:'eth_accounts'})
  const network=await provider.request({method:'eth_chainId'})
  if(!Array.isArray(accounts)||isolated(accounts[0])!==getAddress(owner)||network!=='0x3e7')throw Error('Reconnect the selected position account on HyperEVM.')
}
export async function sendReviewed(provider:Provider,owner:Address,review:Step,fresh:Step,until:number,beforeSend?:()=>void){
  await assertSigner(provider,owner)
  // Closing by shares has fixed calldata. Debt may accrue while the wallet is open.
  // Allow only the reviewed 0.1% repayment buffer and never accept a smaller withdrawal.
  const sameAmount=review.amount===fresh.amount ||
    (review.title===labels.repayAll&&fresh.amount<=review.amount+(review.amount+999n)/1000n) ||
    (review.title===labels.withdrawAll&&fresh.amount>=review.amount)
  if(Date.now()>=until||review.to!==fresh.to||review.data!==fresh.data||review.value!==fresh.value||!sameAmount||review.title!==fresh.title)
    throw Error('Review expired or transaction changed. Review again.')
  beforeSend?.()
  return provider.request({method:'eth_sendTransaction',params:[{from:owner,to:fresh.to,data:fresh.data,value:toHex(fresh.value),chainId:'0x3e7'}]})
}
