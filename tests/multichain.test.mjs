import test from 'node:test'
import assert from 'node:assert/strict'
import {config,origins,hype,usdc,vaultDestination} from '../multichain/routes.mjs'
import {vaultPaymentAssets} from '../src/lib/vault-payment-assets.ts'
import {TARGET_CHAIN} from '../src/lib/elysium-bridge-tracker.ts'

test('public routing only targets the Elysium HYPE and USDC contracts',()=>{
  assert.deepEqual(config.chains.to.allow,[TARGET_CHAIN])
  assert.equal(config.buildUrl,false)
  assert.equal(config.hiddenUI.reverseTokensButton,true)
  assert.deepEqual(config.tokens.to.allow,[vaultPaymentAssets.HYPE,vaultPaymentAssets.USDC].map(({address})=>({chainId:TARGET_CHAIN,address})))
  assert.equal(new Set(config.chains.from.allow).size,17)
  assert.ok(!config.chains.from.allow.includes(TARGET_CHAIN))
  for(const id of [1,56,1151111081099710,8453,999]) assert.ok(config.chains.from.allow.includes(id))
})
test('completion opens the correct separate deposit review without any amount or address parameters',()=>{
  for(const [fromChainId] of origins) {
    for(const [address,decimals,path] of [[hype,18,'/vault'],[usdc,6,'/usdc/vault']]){
      const route={fromChainId,toChainId:99901,toToken:{chainId:99901,address,decimals}}
      assert.equal(vaultDestination(route),path+'#vault-deposit')
      for(const invalid of [{fromChainId:99901},{toChainId:1},{toToken:null},
        ...[{chainId:1},{decimals:8},{address:'0x1234'}].map(change=>({toToken:{...route.toToken,...change}}))])
        assert.equal(vaultDestination({...route,...invalid}),null)
    }
  }
  assert.equal(vaultDestination(null),null)
})
