import { useEffect, useState, type FormEvent } from 'react'
import type { Hex } from 'viem'

type Settlement = {
  status: string
  amount: string
  recipient: string
  role: 'owner' | 'winner'
  hash: Hex | null
  closesAt: string
  sendingEnabled: boolean
}

export default function PrivateSettlement({ marketId, title, wallet, accessToken, onChange }: {
  marketId: string
  title: string
  wallet: string | null
  accessToken: () => Promise<string | undefined>
  onChange: (status: string) => void
}) {
  const key = 'veylora:hype-payment:' + marketId
  const [details, setDetails] = useState<Settlement>()
  const [hash, setHash] = useState(() => { try { return localStorage.getItem(key) || '' } catch { return '' } })
  const [shieldAmount, setShieldAmount] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function request(action: string, evidence = {}) {
    const token = await accessToken()
    if (!token) throw new Error('Connect and verify your Elysium wallet.')
    const response = await fetch('/api/settlement/private', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ marketId, action, ...evidence }),
    })
    const result = await response.json() as Settlement & { ok?: boolean; error?: string }
    if (!response.ok || !result.ok) throw new Error(result.error || 'Could not load the settlement.')
    return result
  }

  useEffect(() => {
    let active = true
    void request('details').then(result => { if (active) setDetails(result) })
      .catch(error => { if (active) setMessage(error.message) })
    return () => { active = false }
  }, [marketId])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setMessage('')
    try { await action() }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Could not complete the action.') }
    finally { setBusy(false) }
  }

  async function update(action: string, evidence?: object) {
    const result = await request(action, evidence)
    setDetails(result)
    onChange(result.status)
  }

  async function openWallet() {
    if (!wallet) throw new Error('Connect and verify your Elysium wallet.')
    const { cloakWallet } = await import('./lib/cloak-wallet')
    return cloakWallet(wallet)
  }

  const owner = details?.role === 'owner'
  const confirmed = details?.status === 'settlement_confirmed' || details?.status === 'completed'

  return <>
    <h2>Private HYPE settlement</h2>
    <p>{title}</p>
    {details && <>
      <p><strong>{details.amount} HYPE</strong> · Elysium Testnet</p>
      {details.hash && <p><a href={'https://explorer-elysium-testnet.t.conduit.xyz/tx/' + details.hash} target="_blank" rel="noreferrer">Open transaction in explorer</a></p>}
      {confirmed
        ? <p>{details.status === 'completed' ? 'Trade completed.' : 'The winning bidder’s payment note was verified.'}</p>
        : owner
          ? <>
            {details.hash
              ? <p>Waiting for the winning bidder to verify receipt.</p>
              : details.sendingEnabled
                ? <>
                  <form onSubmit={(event: FormEvent) => {
                    event.preventDefault()
                    void run(async () => {
                      const account = await openWallet()
                      await account.shield(shieldAmount)
                      setMessage('HYPE added to your private balance.')
                    })
                  }}>
                    <label>Shield HYPE from your wallet<input value={shieldAmount} onChange={event => setShieldAmount(event.target.value)} inputMode="decimal" required /></label>
                    <p>The wallet deposit is public. The RFQ payment uses the private balance.</p>
                    <button className="quiet" disabled={busy || !!hash}>Shield test HYPE</button>
                  </form>
                  <button className="primary full" disabled={busy || !!hash} onClick={() => void run(async () => {
                    const account = await openWallet()
                    const sent = await account.send(details.recipient, details.amount, setMessage)
                    setHash(sent)
                    try { localStorage.setItem(key, sent) } catch { /* The hash remains visible for manual recovery. */ }
                    setMessage('Transfer broadcast. Save the hash and submit it after three confirmations.')
                  })}>Send {details.amount} HYPE privately</button>
                </>
                : <p>Sending from Veylora is paused while the Cloak relayer is unavailable.</p>}
            <form onSubmit={event => { event.preventDefault(); void run(() => update('submit', { hash })) }}>
              <label>{details.hash ? 'Replace submitted transaction hash' : 'Cloak transaction hash'}<input value={hash} onChange={event => setHash(event.target.value)} pattern="0x[0-9a-fA-F]{64}" spellCheck={false} required /></label>
              <button className="quiet" disabled={busy}>Submit payment evidence</button>
            </form>
          </>
          : details.hash
            ? <><p>Your wallet will open this payment note locally. Veylora receives evidence for this payment only.</p>
              <button className="primary full" disabled={busy} onClick={() => void run(async () => {
                const account = await openWallet()
                const opening = await account.reveal(details.recipient, details.amount, details.hash!, details.closesAt)
                await update('verify', { opening })
              })}>Verify private receipt</button></>
            : <p>Waiting for the request owner to submit the Cloak payment.</p>}
      {owner && details.status === 'settlement_confirmed' &&
        <button className="primary full" disabled={busy} onClick={() => void run(() => update('complete'))}>Confirm trade completion</button>}
    </>}
    <p role="status">{message || (busy ? 'Working…' : details ? '' : 'Loading settlement…')}</p>
  </>
}
