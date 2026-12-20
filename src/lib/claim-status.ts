import { formatUnits, type Hex } from 'viem'
import { addPaymentActivity } from './vault-activity.ts'
import { giveawayMode } from './vault-giveaway.ts'
import { vaultPaymentAssets, type VaultPaymentAsset } from './vault-payment-assets.ts'
import type { VaultJournal } from './hype-vault-storage'

type Entry = VaultJournal['outbox'][number]
type Marker = { nullifier: Hex; amount: string }
export type ClaimCheck = Marker & { hash: Hex; claimed: boolean }

export function trackable(entry: Entry) {
  return !entry.invoiceId && (!!entry.tracking || giveawayMode(entry.ticket) === 'open')
}

// A click, a missing receipt or a failed read never establishes redemption.
// Query only the output note's nullifier. Never send a ticket or a claim answer.
export async function inspectLinks(entries: Entry[], height: bigint,
  recover: (ticket: string) => Promise<Marker>,
  spent: (key: Hex, block: bigint) => Promise<boolean>) {
  const checks: ClaimCheck[] = []
  if (height < 2n) return checks
  for (let i = 0; i < entries.length; i += 2) {
    const results = await Promise.allSettled(entries.slice(i,i+2).map(async entry => {
      const marker = entry.tracking ?? await recover(entry.ticket)
      const claimed = await spent(marker.nullifier, height - 1n)
      if (typeof claimed !== 'boolean') throw new Error('Claim status unavailable.')
      return { ...marker, hash: entry.hash, claimed }
    }))
    for (const result of results) if (result.status === 'fulfilled') checks.push(result.value)
  }
  return checks
}

// Merge into the latest journal under the same lock as payments and read markers.
export function applyClaimChecks(j: VaultJournal, checks: ClaimCheck[], asset: VaultPaymentAsset) {
  let changed = false
  for (const result of checks) {
    const index = j.outbox.findIndex(e => e.hash === result.hash && !e.invoiceId)
    if (index === -1) continue
    const entry = j.outbox[index]
    if (entry.tracking && entry.tracking.nullifier !== result.nullifier) continue
    if (result.claimed) {
      j.activity = addPaymentActivity(j.activity, {
        id: 'claimed:' + entry.hash, direction: 'claimed',
        kind: !entry.payroll && giveawayMode(entry.ticket) ? 'giveaway' : 'payment',
        amount: formatUnits(BigInt(result.amount),vaultPaymentAssets[asset].decimals),
        ...(asset !== 'HYPE' ? { asset } : {}), at: Date.now(),
      })
      j.outbox.splice(index,1)
      changed = true
    } else if (!entry.tracking) {
      entry.tracking = {nullifier:result.nullifier, amount:result.amount}
      changed = true
    }
  }
  return changed
}
