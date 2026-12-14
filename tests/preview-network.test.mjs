import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mainnetNetwork,pqNetwork,generateReceiveKey } from '@gloamtrade/sdk'
import { build } from 'esbuild'
import { vaultPaymentAssets } from '../src/lib/vault-payment-assets.ts'
import { sdkReceiveTag,veyloraReceiveTag } from '../src/lib/hype-vault-tags.ts'
import { nativeBridgeRequest } from '../src/lib/elysium-bridge-wallet.ts'
import { INBOX } from '../src/lib/elysium-bridge-tracker.ts'

test('both preview routes pin the SDK mainnet PQ vault and asset metadata',async()=>{
  const bundle=await build({entryPoints:['src/lib/hype-vault-config.ts'],bundle:true,platform:'node',format:'esm',write:false})
  const cfg=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'))
  const network=pqNetwork(mainnetNetwork('elysium'))
  assert.equal(cfg.ELYSIUM_MAINNET_CHAIN_ID,network.chainId)
  assert.equal(vaultPaymentAssets.USDC.address,network.assets.find(a=>a.symbol==='USDC').address.toLowerCase())
  for(const path of ['/vault','/usdc/vault']){
    globalThis.window={location:{pathname:path}}
    const c=cfg.readHypeVaultConfig()
    assert.equal(c.asset,path==='/vault'?'HYPE':'USDC')
    assert.equal(c.block,network.deployBlock)
    assert.equal(c.pool,network.pool.toLowerCase())
    assert.equal(c.relay,path==='/vault'?'/api/hype-relay':'/api/hype-relay?vault=usdc')
  }
  delete globalThis.window
})
test('classic receive keys cannot be used for new mainnet invoices',async()=>{
  assert.equal(sdkReceiveTag((await generateReceiveKey({postQuantum:false})).tag),null)
  const {tag}=await generateReceiveKey({postQuantum:true})
  assert.equal(sdkReceiveTag(veyloraReceiveTag(tag)),tag)
})
test('bridge requests bind native value and chain direction',()=>{
  const account='0x1111111111111111111111111111111111111111'
  const deposit=nativeBridgeRequest('deposit',account,'0.001')
  const withdrawal=nativeBridgeRequest('withdraw',account,'0.001')
  assert.equal(deposit.chain,999)
  assert.equal(deposit.to,INBOX)
  assert.equal(withdrawal.chain,99901)
  assert.equal(withdrawal.recipient,account)
  assert.equal(BigInt(deposit.value),10n**15n)
})
