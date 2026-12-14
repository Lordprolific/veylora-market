import '../mainnet-preview/style.css'
import { watchMarketWallets, type MarketWallet } from './lib/elysium-market-auth'
import { formatMainnetHype, publicMainnetSnapshot } from './lib/mainnet-workspace-read.mjs'
import { inspectElysium } from '../mainnet-preview/inspect.mjs'

const status = document.querySelector<HTMLParagraphElement>('#network-result')!
const list = document.querySelector<HTMLSelectElement>('#wallet-list')!
const connect = document.querySelector<HTMLButtonElement>('#wallet-connect')!
const refresh = document.querySelector<HTMLButtonElement>('#wallet-refresh')!
const clear = document.querySelector<HTMLButtonElement>('#wallet-clear')!
const walletState = document.querySelector<HTMLParagraphElement>('#wallet-state')!
const balance = document.querySelector<HTMLDListElement>('#wallet-balance')!
const balanceValue = document.querySelector<HTMLElement>('#balance-value')!
let current: MarketWallet | null = null
let wallets: MarketWallet[] = []
let version = 0
let connecting = false

void inspectElysium({signal:AbortSignal.timeout(12_000)}).then((result: {chainId:number;block:bigint}) => {
  status.textContent = 'Chain ' + result.chainId + ' verified at block ' + result.block.toLocaleString('en-US') + '.'
}).catch(() => { status.textContent = 'Could not independently verify the Elysium RPC. No transactions are enabled.' })

function presentation() {
  connect.disabled = connecting || !wallets.some(wallet => wallet.id === list.value)
  refresh.hidden = clear.hidden = current === null
}
async function read() {
  const choice = current
  const start = ++version
  balance.hidden = true
  balanceValue.textContent = ''
  if (!choice) return
  walletState.textContent = 'Checking your mainnet balance…'
  try {
    const snapshot = await publicMainnetSnapshot(choice.provider)
    if (start !== version || current !== choice) return
    walletState.textContent = snapshot.account.slice(0, 8) + '…' + snapshot.account.slice(-6)
    balanceValue.textContent = formatMainnetHype(snapshot.balance) + ' HYPE'
    balance.hidden = false
  } catch (error) {
    if (start === version) walletState.textContent = error instanceof Error ? error.message : 'Mainnet balance unavailable.'
  }
}
function disconnect() {
  current?.provider.removeListener?.('accountsChanged', read)
  current?.provider.removeListener?.('chainChanged', read)
  current?.provider.removeListener?.('disconnect', disconnect)
  current = null
  ++version
  balance.hidden = true
  balanceValue.textContent = ''
  walletState.textContent = ''
  presentation()
}
watchMarketWallets(next => {
  const selected = list.value
  wallets = next
  list.replaceChildren(new Option(next.length ? 'Select a wallet' : 'No browser wallet detected', ''), ...next.map(w => new Option(w.name,w.id)))
  if (next.some(w => w.id === selected)) list.value = selected
  else if (next.length === 1) list.value = next[0].id
  presentation()
})
list.addEventListener('change', disconnect)
clear.addEventListener('click', disconnect)
refresh.addEventListener('click', () => { void read() })
connect.addEventListener('click', async () => {
  const wallet = wallets.find(w => w.id === list.value)
  if (!wallet || connecting) return
  disconnect()
  const attempt = version
  connecting = true
  presentation()
  walletState.textContent = 'Waiting for your wallet…'
  try {
    await wallet.provider.request({method:'eth_requestAccounts'})
    if (version !== attempt || list.value !== wallet.id) return
    current = wallet
    wallet.provider.on?.('accountsChanged', read)
    wallet.provider.on?.('chainChanged', read)
    wallet.provider.on?.('disconnect', disconnect)
    await read()
  } catch {
    if (version === attempt) walletState.textContent = 'Wallet was not connected.'
  } finally {
    connecting = false
    presentation()
  }
})
