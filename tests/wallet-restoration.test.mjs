import test from 'node:test'
import assert from 'node:assert/strict'
import { readAuthorizedAccount, readMarketWallet, preferredMarketWallet, rememberMarketWallet } from '../src/lib/elysium-market-auth.ts'
import { workspaceProfileStorageKey, readWorkspaceProfile } from '../src/lib/workspace-profile.ts'
import { connectBridgeWallet } from '../src/lib/elysium-bridge-wallet.ts'

const a='0x'+'a'.repeat(40), b='0x'+'b'.repeat(40)
test('HyperEVM keeps the account visible but cannot authorize a vault',async()=>{
  const calls=[]
  const provider={request:async({method})=>{ calls.push(method);return method==='eth_accounts'?[a]:'0x3e7' }}
  assert.equal(await readAuthorizedAccount(provider),a)
  assert.equal(await readMarketWallet(provider),null)
  assert.equal((await connectBridgeWallet(provider,999)).toLowerCase(),a)
  assert.ok(calls.every(m=>m==='eth_accounts'||m==='eth_chainId'))
})
test('empty permissions hide the account without requesting a connection',async()=>{
  assert.equal(await readAuthorizedAccount({request:async({method})=>{assert.equal(method,'eth_accounts');return []}}),null)
})
test('a new provider UUID retains the chosen wallet and profiles stay scoped to each address',()=>{
  const data = new Map()
  globalThis.window={localStorage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}}
  try{
    const first={id:'eip6963:io.metamask:one'}, okx={id:'eip6963:com.okex.wallet:two'}
    rememberMarketWallet(okx)
    const next={id:'eip6963:com.okex.wallet:next'}
    assert.equal(preferredMarketWallet([first,next]),next)
    const key=workspaceProfileStorageKey(a)
    data.set(key,JSON.stringify({name:'A',icon:'moon',theme:'graphite'}))
    assert.equal(workspaceProfileStorageKey(null),null)
    assert.equal(readWorkspaceProfile(workspaceProfileStorageKey(b)).name,'')
    assert.deepEqual(readWorkspaceProfile(key),{name:'A',icon:'moon',theme:'graphite',photo:null})
  } finally { delete globalThis.window }
})
