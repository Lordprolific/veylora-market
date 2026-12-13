import { test } from 'node:test'
import assert from 'node:assert/strict'
import { verifyLaunch } from './verify-official-token-launch.mjs'
import { isVerifiedLaunch } from '../token/release-state.mjs'
const ca='0x'+'a'.repeat(40), tx='0x'+'b'.repeat(64), pool='0x'+'c'.repeat(64), bh='0x'+'d'.repeat(64)
const word=(n)=>'0x'+n.toString(16).padStart(64,'0')
const launchLog={address:'0x38d3ef3a06d18fa3286fb5deafe611be725fcd15',
topics:['0x4961817ce3ab7655aeb0a1693c07f08a5b793c56901461b33bb3753758244c6f','0x'+'0'.repeat(24)+'a'.repeat(40),word(1n),pool]}
const receipt={status:'0x1',transactionHash:tx,blockNumber:'0x123',blockHash:bh,logs:[launchLog]}
const rpc=(out={})=>async (m,p)=>{
 if (m==='eth_call') { assert.equal(p[1],'0x123'); return p[0].data==='0x313ce567'?word(18n):word(10n**27n) }
 return ({eth_chainId:'0x1863d',eth_getTransactionReceipt:receipt,eth_getBlockByNumber:{hash:bh},eth_getCode:'0x61',...out})[m]
}
test('launch receipt pins token, pool, actual supply and block',async()=>{
  const d=await verifyLaunch({ca,tx},rpc())
  assert.ok(isVerifiedLaunch(d)); assert.equal(d.totalSupply,'1000000000'); assert.equal(d.block,'291'); assert.equal(d.poolId,pool)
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
