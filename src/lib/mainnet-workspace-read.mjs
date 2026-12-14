const ADDRESS = /^0x[0-9a-f]{40}$/i
const QUANTITY = /^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/i
export const MAINNET_CHAIN_ID = '0x1863d'

// Use the wallet's own read transport. Account and chain are checked again
// after the balance read so an account or chain change clears stale values.
export async function publicMainnetSnapshot(provider) {
  const chain = await provider.request({method:'eth_chainId'})
  if (chain !== MAINNET_CHAIN_ID) throw Error('Select Elysium mainnet (99901) in your wallet. No network was switched automatically.')
  const accounts = await provider.request({method:'eth_accounts'})
  const account = Array.isArray(accounts) ? accounts[0] : null
  if (typeof account !== 'string' || !ADDRESS.test(account) || /^0x0{40}$/i.test(account)) throw Error('No account is connected.')
  const balance = await provider.request({method:'eth_getBalance',params:[account,'latest']})
  const [confirmedChain, confirmedAccounts] = await Promise.all([
    provider.request({method:'eth_chainId'}), provider.request({method:'eth_accounts'}),
  ])
  if (confirmedChain !== chain || !Array.isArray(confirmedAccounts) || confirmedAccounts[0]?.toLowerCase?.() !== account.toLowerCase()) {
    throw Error('Wallet account or network changed. Refresh the balance.')
  }
  if (typeof balance !== 'string' || !QUANTITY.test(balance)) throw Error('Mainnet balance was unavailable.')
  return {account, balance:BigInt(balance)}
}
export function formatMainnetHype(raw) {
  const base = 10n ** 18n
  const fraction = (raw % base).toString().padStart(18,'0').replace(/0+$/,'')
  return (raw/base).toLocaleString('en-US') + (fraction ? '.' + fraction : '')
}
