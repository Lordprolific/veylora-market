import {keccak256} from 'viem'
import solc from 'solc'
import {readFileSync} from 'node:fs'

export function compileBaskets(){
  const sources=Object.fromEntries(['BasketPricing.sol','Basket.sol','Preview.sol'].map(file=>[file,{content:readFileSync(new URL(file,import.meta.url),'utf8')}]))
  const result=JSON.parse(solc.compile(JSON.stringify({
    language:'Solidity',sources,settings:{
      optimizer:{enabled:true,runs:1},evmVersion:'paris',
      outputSelection:{'*':{'*':['evm.deployedBytecode.object','evm.bytecode.object','abi']}}
    }
  })))
  for(const error of result.errors??[])if(error.severity==='error')throw Error(error.formattedMessage)
  const build=name=>{
    const data=result.contracts[name==='BasketPricing'?'BasketPricing.sol':name!=='Preview'?'Basket.sol':name+'.sol'][name]
    return {runtime:'0x'+data.evm.deployedBytecode.object,bytecode:'0x'+data.evm.bytecode.object,abi:data.abi}
  }
  const pricing=build('BasketPricing')
  if(!sources['Basket.sol'].content.includes('PRICING_HASH='+keccak256(pricing.runtime)+';'))throw Error('Pricing module hash mismatch')
  return {pricing,factory:build('BasketFactory'),basket:build('Basket'),preview:build('Preview')}
}
