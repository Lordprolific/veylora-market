import { inspectElysium } from './inspect.mjs'

const result = document.querySelector('#network-result')
const button = document.querySelector('#recheck')
async function check() {
  button.disabled = true
  result.textContent = 'Checking chain 99901 and the upstream vault…'
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const state = await inspectElysium({signal:controller.signal})
    result.textContent = `Chain ${state.chainId} confirmed. The upstream Gloam vault has deployed code at block ${state.block.toLocaleString('en-US')}. This does not verify VeyLora payment flows.`
  } catch {
    result.textContent = 'Could not confirm the Elysium mainnet vault from this connection. No funds can move from this page.'
  } finally {
    clearTimeout(timer)
    button.disabled = false
  }
}
button.addEventListener('click', check)
void check()
