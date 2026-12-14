import release from './verified-launch.json'
import { formatSupply, isVerifiedLaunch } from './release-state.mjs'

const node = (id: string) => document.getElementById(id)!
const anchor = (id: string) => node(id) as HTMLAnchorElement
const explorer = 'https://elysium.kinetiq.xyz'

if (isVerifiedLaunch(release)) {
  const { token, transaction, initialSupplyRaw, totalSupplyRaw, decimals, block, market } = release
  node('launch-state').replaceChildren(document.createElement('span'), ' Verified on Elysium mainnet')
  node('launch-state').classList.add('live')
  node('official-address').textContent = token
  anchor('open-contract').href = explorer + '/address/' + token
  anchor('open-launch').href = explorer + '/tx/' + transaction
  if (market) {
    anchor('open-market').href = market
    anchor('open-market').hidden = false
  }
  node('launch-pending').hidden = true
  node('launch-proof').hidden = false
  node('supply-label').textContent = 'Initial issuance'
  node('supply-value').textContent = formatSupply(initialSupplyRaw, decimals)
  node('block-supply').textContent = formatSupply(totalSupplyRaw, decimals)
  node('block-supply-row').hidden = false
  node('decimals').textContent = String(decimals)
  node('block').textContent = BigInt(block).toLocaleString('en-US')
  node('decimals-row').hidden = false
  node('block-row').hidden = false
  node('copy-address').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(token)
      node('copy-status').textContent = 'Contract address copied.'
    } catch {
      const range = document.createRange()
      range.selectNodeContents(node('official-address'))
      const selection = window.getSelection()
      if (selection) {
        selection.removeAllRanges()
        selection.addRange(range)
      }
      node('copy-status').textContent = 'Select and copy the full address above.'
    }
  })
}
