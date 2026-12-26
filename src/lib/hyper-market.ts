import { createPublicClient,erc20Abi,fallback,type Address } from 'viem'
import { hyperEvm } from 'viem/chains'
import { publicRpc } from './public-rpc.js'
import { abi,blue,manager,id,params,oracle,irm,usdc,khype,sharesValue,verifyMarket,plan, type Action,type Position } from './position-engine.js'
import { wad } from './market-math.js'

export const rpc=createPublicClient({chain:hyperEvm,cacheTime:0,transport:fallback([
  publicRpc(hyperEvm.rpcUrls.default.http[0],5000),publicRpc('https://hyperliquid.drpc.org',5000)
],{retryCount:0})})
export async function market(staking:boolean,account?:Address){
  const [network,b]=await Promise.all([rpc.getChainId(),rpc.getBlock()])
  if(network!==999||Math.abs(Date.now()/1000-Number(b.timestamp))>120)throw Error('Cannot verify a recent HyperEVM block.')
  const blockNumber=b.number
  const common={blockNumber,abi,address:blue} as const
  const balance=(address:Address,who:Address)=>rpc.readContract({blockNumber,abi:erc20Abi,address,functionName:'balanceOf',args:[who]})
  const wallet=account?await Promise.all([rpc.getBalance({address:account,blockNumber}),balance(khype,account),balance(usdc,account)]):[0n,0n,0n]
  const empty={account:account??blue,hype:wallet[0],receipt:wallet[1],stable:wallet[2],supplied:0n,debt:0n,collateral:0n,supplyShares:0n,debtShares:0n,room:0n,price:0n}
  if(staking){
    const [code,total]=await Promise.all([rpc.getCode({address:manager,blockNumber}),rpc.readContract({blockNumber,abi:erc20Abi,address:khype,functionName:'totalSupply'})])
    if(!code||code==='0x'||!total)throw Error('Staking manager unavailable.')
    return {blockNumber,total,p:empty,apr:0n,supplyApr:0n}
  }
  const [configuration,state,price,pos,cash]=await Promise.all([
    rpc.readContract({...common,functionName:'idToMarketParams',args:[id]}),
    rpc.readContract({...common,functionName:'market',args:[id]}),
    rpc.readContract({...common,address:oracle,functionName:'price'}).catch(()=>0n),
    account?rpc.readContract({...common,functionName:'position',args:[id,account]}):[0n,0n,0n] as const,
    balance(usdc,blue)])
  verifyMarket(configuration)
  const [assets,totalShares,loans,borrowShares,last,fee]=state
  if(!last||last>b.timestamp||loans>assets||fee>wad)throw Error('Unexpected market state.')
  const rate=await rpc.readContract({...common,address:irm,functionName:'borrowRateView',args:[params,state]})
  const elapsed=rate*(b.timestamp-last)
  const second=elapsed*elapsed/(2n*wad)
  const accrued=loans*(elapsed+second+second*elapsed/(3n*wad))/wad
  const earnings=accrued*fee/wad
  const feeShares=earnings*(totalShares+1000000n)/(assets+accrued-earnings+1n)
  const p:Position={...empty,supplied:sharesValue(pos[0],assets+accrued,totalShares+feeShares,false),
    debt:sharesValue(pos[1],loans+accrued,borrowShares,true),collateral:pos[2],supplyShares:pos[0],debtShares:pos[1],
    price,room:cash<assets-loans?cash:assets-loans}
  const annual=rate*31536000n
  const supply=assets?annual*loans*(wad-fee)/(assets*wad):0n
  return {blockNumber,total:assets,p,apr:(annual*10000n+wad/2n)/wad,supplyApr:(supply*10000n+wad/2n)/wad}
}
export async function simulate(action:Action,input:string,account:Address,reviewedApproval?:bigint){
  const {p,blockNumber}=await market(['stake','queue','claim'].includes(action),account)
  const allowance=['queue','collateral','supply','repay','repayAll'].includes(action)?
    await rpc.readContract({abi:erc20Abi,address:action==='queue'||action==='collateral'?khype:usdc,functionName:'allowance',args:[account,action==='queue'?manager:blue],blockNumber}):0n
  const step=plan(action,input,p,allowance,reviewedApproval)
  const tx={account,to:step.to,data:step.data,value:step.value}
  const [result,gas,gasPrice]=await Promise.all([rpc.call(tx),rpc.estimateGas(tx),rpc.getGasPrice()])
  if(step.approval&&result.data&&BigInt(result.data)===0n)throw Error('Approval rejected by token.')
  if(gas*gasPrice+step.value>p.hype)throw Error('Insufficient HYPE for network fees.')
  return {step,fee:gas*gasPrice,until:Date.now()+90000}
}
