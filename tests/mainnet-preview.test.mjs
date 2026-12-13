import test from 'node:test'
import assert from 'node:assert/strict'
import { ELYSIUM_MAINNET, inspectElysium } from '../mainnet-preview/inspect.mjs'

function transport(results) {
  const calls = []
  return {calls, fetcher: async (url, init) => {
    assert.equal(url, ELYSIUM_MAINNET.rpc)
    assert.equal(init.credentials, 'omit')
    const {method, params} = JSON.parse(init.body)
    calls.push([method, params])
    const result = results.shift()
    return {ok:true,json:async () => ({jsonrpc:'2.0',id:1,result})}
  }}
}

test('mainnet reference uses a block-pinned read and no write methods',async () => {
  const t = transport(['0x1863d','0x1500000','0x6000'])
  assert.deepEqual(await inspectElysium(t), {chainId:99901,block:0x1500000n,upstreamCodePresent:true})
  assert.deepEqual(t.calls, [['eth_chainId',[]],['eth_blockNumber',[]],['eth_getCode',[ELYSIUM_MAINNET.vault,'0x1500000']]])
})

test('testnet is rejected before any vault inspection',async () => {
  const t=transport(['0x185d9','0x1500000','0x6000'])
  await assert.rejects(inspectElysium(t), /Wrong chain/)
  assert.deepEqual(t.calls,[['eth_chainId',[]]])
})

test('absent bytecode, pre-deployment block, and malformed RPC response fail closed',async () => {
  await assert.rejects(inspectElysium(transport(['0x1863d','0x1500000','0x'])), /code missing/)
  await assert.rejects(inspectElysium(transport(['0x1863d','0x1','0x6000'])), /pre-deployment/)
  await assert.rejects(inspectElysium(transport([null])), /Unexpected response/)
})
