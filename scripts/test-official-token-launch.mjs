import { test } from 'node:test'
import assert from 'node:assert/strict'
import { verifyLaunch } from './verify-official-token-launch.mjs'
import { formatSupply, isVerifiedLaunch } from '../token/release-state.mjs'
const ca='0x'+'a'.repeat(40), tx='0x'+'b'.repeat(64), pool='0x'+'c'.repeat(64), bh='0x'+'d'.repeat(64)
const word=(n)=>'0x'+n.toString(16).padStart(64,'0')
const original = 10n**27n
const account = word(1n)
const zero = word(0n)
const transfer = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const transferLog = (from,to,n) => ({address:ca,topics:[transfer,from,to],data:word(n)})
const launchTerms = (n) => '0x'+ [1n,0n,0n,n,0n,0n,0n,0n,0n].map(x=>word(x).slice(2)).join('')
const launchLog={address:'0x38d3ef3a06d18fa3286fb5deafe611be725fcd15',
topics:['0x4961817ce3ab7655aeb0a1693c07f08a5b793c56901461b33bb3753758244c6f','0x'+'0'.repeat(24)+'a'.repeat(40),word(1n),pool],data:launchTerms(original)}
const receipt={status:'0x1',transactionHash:tx,blockNumber:'0x123',blockHash:bh,logs:[transferLog(zero,account,original),launchLog]}
const rpc=(out={},supply=original)=>async (m,p)=>{
 if (m==='eth_call') { assert.equal(p[1],'0x123'); return p[0].data==='0x313ce567'?word(18n):word(supply) }
 return ({eth_chainId:'0x1863d',eth_getTransactionReceipt:receipt,eth_getBlockByNumber:{hash:bh},eth_getCode:'0x61',...out})[m]
}
test('launch receipt pins token, pool, actual supply and block',async()=>{
  const d=await verifyLaunch({ca,tx},rpc())
  assert.ok(isVerifiedLaunch(d)); assert.equal(d.totalSupplyRaw,original.toString()); assert.equal(formatSupply(d.initialSupplyRaw,18),'1,000,000,000'); assert.equal(d.block,'291'); assert.equal(d.poolId,pool)
})
test('reject wrong network, reverted receipt, wrong CA and noncanonical transaction',async()=>{
 await assert.rejects(verifyLaunch({ca,tx},rpc({eth_chainId:'0x1'})),/Wrong chain/)
 await assert.rejects(verifyLaunch({ca,tx},rpc({eth_getTransactionReceipt:{...receipt,status:'0x0'}})),/No successful/)
 await assert.rejects(verifyLaunch({ca:'0x'+'e'.repeat(40),tx},rpc()),/Montra factory/)
 await assert.rejects(verifyLaunch({ca,tx},rpc({eth_getBlockByNumber:{hash:tx}})),/not canonical/)
})
test('no live UI without evidence and no lookalike market link',async()=>{
 assert.equal(isVerifiedLaunch(null),false)
 await assert.rejects(verifyLaunch({ca,tx,market:'https://example.com/token/'+ca},rpc()),/market URL/)
 await assert.rejects(verifyLaunch({ca,tx,market:'https://montramarkets.xyz/token/'+ca+'?swap=1'},rpc()),/market URL/)
})

test('reconciles an exact fractional burn from this token only', async () => {
  const burn = transferLog(account, zero, 3826n)
  const r = {...receipt, logs:[...receipt.logs, burn]}
  const d = await verifyLaunch({ca,tx},rpc({eth_getTransactionReceipt:r},original-3826n))
  assert.equal(d.burnedSupplyRaw,'3826')
  assert.equal(formatSupply(d.totalSupplyRaw,18),'999,999,999.999999999999996174')
  assert.ok(isVerifiedLaunch(d))
  assert.equal(isVerifiedLaunch({...d,burnedSupplyRaw:'3825'}),false)
  await assert.rejects(verifyLaunch({ca,tx},rpc({},original-3826n)),/does not reconcile/)
  await assert.rejects(verifyLaunch({ca,tx},rpc({eth_getTransactionReceipt:{...r,logs:[...receipt.logs,{...burn,address:'0x'+'e'.repeat(40)}]}},original-3826n)),/does not reconcile/)
})
test('factory supply must match approved terms and the receipt mint', async () => {
  const modified = {...launchLog,data:launchTerms(original+1n)}
  await assert.rejects(verifyLaunch({ca,tx},rpc({eth_getTransactionReceipt:{...receipt,logs:[receipt.logs[0],modified]}})),/exactly one billion/)
  await assert.rejects(verifyLaunch({ca,tx},rpc({eth_getTransactionReceipt:{...receipt,logs:[launchLog]}})),/does not reconcile/)
  await assert.rejects(verifyLaunch({ca,tx,creator:'0x'+'e'.repeat(40)},rpc()),/Montra factory/)
})
