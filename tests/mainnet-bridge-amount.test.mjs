import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatEther, maxUint256, numberToHex, parseEther } from 'viem'
import { nativeBridgeRequest, prepareNativeBridge } from '../src/lib/elysium-bridge-wallet.ts'

const account = '0x1111111111111111111111111111111111111111'

test('mainnet bridge encodes larger native HYPE deposits and withdrawals exactly', () => {
  for (const direction of ['deposit', 'withdraw']) {
    for (const input of ['1.000000000000000001', '25.123456789012345678', '900', formatEther(maxUint256)]) {
      const plan = nativeBridgeRequest(direction, account, input)
      assert.equal(plan.amount, parseEther(input))
      assert.equal(BigInt(plan.value), parseEther(input))
      assert.equal(plan.recipient, account)
      assert.equal(plan.chain, direction === 'deposit' ? 999 : 99901)
    }
  }
})

test('mainnet bridge rejects zero, invalid precision and uint256 overflow', () => {
  for (const input of ['0', '0.0000000000000000001', '-25', '1e3', '1,000', formatEther(maxUint256 + 1n)]) {
    assert.throws(() => nativeBridgeRequest('deposit', account, input))
  }
})

test('larger withdrawal still requires balance for amount plus gas', async () => {
  const amount = parseEther('25')
  const rpc = balance => async (chain, method) => {
    assert.equal(chain, 99901)
    if (method === 'eth_chainId') return numberToHex(99901)
    if (method === 'eth_estimateGas') return numberToHex(50_000)
    if (method === 'eth_gasPrice') return numberToHex(1_000_000_000)
    if (method === 'eth_getBalance') return numberToHex(balance)
    throw new Error('Unexpected RPC method: ' + method)
  }
  await assert.rejects(prepareNativeBridge('withdraw', account, '25', rpc(amount)), /Not enough HYPE/)
  const plan = await prepareNativeBridge('withdraw', account, '25', rpc(amount + parseEther('0.01')))
  assert.equal(plan.amount, amount)
  assert.ok(plan.maximumFee > 0n)
})
