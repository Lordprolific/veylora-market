import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { generateReceiveKey } from '@gloamtrade/sdk'
import { depositCapacity, parseVaultPaymentAmount, vaultPaymentAssets } from '../src/lib/vault-payment-assets.ts'
import { makeInvoice, parseVaultLink, vaultLink } from '../src/lib/hype-payment-links.ts'
import { pageAsset, testnetVaultApi } from '../src/lib/testnet-vault-route.ts'
import { localVaultId } from '../src/lib/hype-vault-storage.ts'
const pool='0x10c4b04c78c9d4713877f36f0ded13ac61f487e1'
test('VEYLORA matches verified launch and maintains smallest units',()=>{
 const launch=JSON.parse(readFileSync('token/verified-launch.json'))
 assert.equal(launch.chainId,99901)
 assert.equal(vaultPaymentAssets.VEYLORA.address,launch.token.toLowerCase())
 assert.equal(vaultPaymentAssets.VEYLORA.decimals,launch.decimals)
 assert.equal(parseVaultPaymentAmount('123456.000000000000000001','VEYLORA').units,123456n*10n**18n+1n)
 for(const bad of ['1e18','-1','0','1000000001','0.0000000000000000001'])assert.throws(()=>parseVaultPaymentAmount(bad,'VEYLORA'))
})
test('deposit capacity closes on zero, disabled or exhausted limits',()=>{
 for(const [on,perDeposit,room,want] of [[false,1n,2n,0n],[true,0n,9n,0n],[true,4n,0n,0n],[true,8n,5n,5n],[true,2n,5n,2n]])
  assert.equal(depositCapacity({on,perDeposit,room}, 'VEYLORA'),want)
})
test('routes and journals stay separate for identical wallet addresses',()=>{
 for(const route of ['vault','claim','giveaway','invoice'])assert.equal(pageAsset('/veylora/'+route),'VEYLORA')
 const ids=['HYPE','USDC','VEYLORA'].map(asset=>localVaultId(99901,pool,pool,asset))
 assert.deepEqual(ids,['HYPE','USDC','VEYLORA'].map(a=>a+':99901:'+pool+':'+pool))
 assert.equal(testnetVaultApi('hype-inbox','VEYLORA'),'/api/hype-inbox?vault=veylora')
})
test('VEYLORA invoice rejects wrong wire format and asset',async()=>{
 const {tag}=await generateReceiveKey({postQuantum:true})
 const invoice=makeInvoice(pool,tag,'12345.1',Date.now(),'VEYLORA')
 const url=new URL(vaultLink('https://example.org',{kind:'invoice',invoice}))
 assert.equal(url.pathname,'/veylora/invoice')
 assert.equal(parseVaultLink(url.hash,pool,['VEYLORA']).invoice.asset,'VEYLORA')
 for(const asset of ['HYPE','USDC'])assert.throws(()=>parseVaultLink(url.hash,pool,[asset]))
 assert.throws(()=>parseVaultLink(url.hash.replace('veylora-invoice','usdc-invoice'),pool,['VEYLORA']))
})
