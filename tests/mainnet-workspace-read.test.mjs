import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAINNET_CHAIN_ID, publicMainnetSnapshot, formatMainnetHype } from '../src/lib/mainnet-workspace-read.mjs'

const account = '0x'+'a'.repeat(40)
const mint = 1000000000000000001n
function fixture({...options}={}) {
  const calls=[]
  let reads=0, chainReads=0
  const provider={request:async ({method,params})=>{
    calls.push(method)
    if(method==='eth_chainId') return (++chainReads>1 ? options.nextChain : options.chain) ?? MAINNET_CHAIN_ID
    if(method==='eth_accounts') return ++reads>1&&options.switchAccount?['0x'+'b'.repeat(40)]:[account]
    if(method==='eth_getBalance') { assert.deepEqual(params,[account,'latest']); return options.balance??('0x'+mint.toString(16)) }
    throw Error('Unexpected wallet action')
  }}
  return {provider,calls}
}
test('reads a real wallet balance in exact units without asking for any signature', async()=>{
  const {provider,calls}=fixture()
  assert.deepEqual(await publicMainnetSnapshot(provider),{account,balance:mint})
  assert.equal(formatMainnetHype(mint),'1.000000000000000001')
  assert.deepEqual(calls,['eth_chainId','eth_accounts','eth_getBalance','eth_chainId','eth_accounts'])
})
test('testnet and wrong chains are rejected before reading a balance',async()=>{
  const {provider,calls}=fixture({chain:'0x185d9'})
  await assert.rejects(publicMainnetSnapshot(provider),/Select Elysium mainnet/)
  assert.deepEqual(calls,['eth_chainId'])
})
test('changes in wallet or chain during a read invalidate the result',async()=>{
  for(const options of [{switchAccount:true},{nextChain:'0x185d9'}]) {
    await assert.rejects(publicMainnetSnapshot(fixture(options).provider),/changed/)
  }
})
test('unavailable and zero balance are not conflated',async()=>{
  await assert.rejects(publicMainnetSnapshot(fixture({balance:'0x'}).provider),/unavailable/)
  assert.equal(formatMainnetHype((await publicMainnetSnapshot(fixture({balance:'0x0'}).provider)).balance),'0')
})
