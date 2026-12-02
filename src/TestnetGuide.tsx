import { useEffect, useState } from 'react'
import { browserWallet, elysium, selectElysium } from './lib/elysium'
import './testnet.css'

async function readQuantity(method: string, signal: AbortSignal) {
  const response = await fetch(elysium.rpcUrls[0], {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: [] }), signal,
  })
  if (!response.ok) throw new Error('The testnet RPC is unavailable.')
  const reply = await response.json()
  if (typeof reply.result !== 'string' || !/^0x[0-9a-f]+$/i.test(reply.result)) throw new Error('Invalid testnet RPC response.')
  return BigInt(reply.result)
}

export default function TestnetGuide() {
  const [status, setStatus] = useState('Checking the RPC…')
  const [refresh, setRefresh] = useState(0)
  const [walletStatus, setWalletStatus] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10000)
    let active = true
    setStatus('Checking the RPC…')
    async function check() {
      if (await readQuantity('eth_chainId', controller.signal) !== BigInt(elysium.chainId)) throw new Error('RPC chain ID mismatch.')
      const height = await readQuantity('eth_blockNumber', controller.signal)
      if (active) setStatus('Latest block ' + height.toLocaleString())
    }
    void check().catch(() => { if (active) setStatus('Could not verify the testnet RPC.') }).finally(() => clearTimeout(timer))
    return () => { active = false; clearTimeout(timer); controller.abort() }
  }, [refresh])
  async function connect() {
    try { await selectElysium(browserWallet()); setWalletStatus('Wallet switched to Elysium Testnet.') }
    catch (error) { setWalletStatus(error instanceof Error ? error.message : 'Wallet request declined.') }
  }
  return <main className="testnet-shell">
    <header className="testnet-nav"><a href="/">Veylora Market</a></header>
    <section className="testnet-hero"><h1>Elysium Testnet</h1><p>Chain 99801 · HYPE test tokens</p>
      <div className="network-status" role="status">{status}</div>
      <button className="testnet-button secondary" onClick={() => setRefresh(count => count + 1)}>Refresh block height</button>
    </section>
    <section className="testnet-grid">
      <article className="testnet-card"><h2>Wallet network</h2><button className="testnet-button" onClick={connect}>Select Elysium Testnet</button><p role="status">{walletStatus}</p></article>
      <article className="testnet-card"><h2>Private HYPE payments</h2><p>Cloak settlement is available from awarded RFQs when the private sending service is online.</p></article>
    </section>
  </main>
}
