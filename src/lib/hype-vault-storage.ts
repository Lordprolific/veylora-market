import type { Scenarios } from './vault-series'
import { pageAsset } from './testnet-vault-route.ts'
import type { VaultPaymentAsset } from './vault-payment-assets'
import type { Book } from './payroll'
import { readPaymentActivity, vaultActivityChanged, type PaymentActivity } from './vault-activity.ts'
import type { SwapRecovery, SwapOutcome, NoteExport, ReceiveKey } from '@gloamtrade/sdk'
import type { Address, Hex } from 'viem'

type Tracking = { nullifier: Hex; amount: string }
export type VaultJournal = {
  version: 1
  receive: ReceiveKey
  payroll?: Book
  scenarios?: Scenarios
  swaps?: {record: SwapRecovery; status: SwapOutcome['state']}[]
  notes: NoteExport[]
  activity?: PaymentActivity[]
  deliveryCursor?: number
  incoming?: { hash: Hex; ticket: string }[]
  fundedBridges?: Hex[]
  paidInvoices?: string[]
  unconfirmedClaims?: { input: Hex; target: Hex }[]
  operation: {
    kind: 'deposit' | 'pay' | 'receive' | 'withdraw'
    payout?: { id:string; index:number; direct:boolean }
    bridgeSource?: Hex
    depositSender?: Address
    paymentKind?: PaymentActivity['kind']
    target?: Hex
    input?: Hex
    hash?: Hex
    tracking?: Tracking
    ticket?: string
    invoiceId?: string
    amount?: string
    recipient?: Address
  } | null
  outbox: { payroll?:boolean; ticket: string; hash: Hex; invoiceId?: string; tracking?: Tracking }[]
}
type Stored = { key: CryptoKey; iv: Uint8Array<ArrayBuffer>; ciphertext: ArrayBuffer }

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('veylora-hype-lab', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('vaults')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function access<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('vaults', mode, mode === 'readwrite' ? { durability: 'strict' } : undefined)
      const req = action(tx.objectStore('vaults'))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error ?? new Error('Local storage was interrupted.'))
    })
  } finally { db.close() }
}

export function vaultJournal(id: string) {
  return {
    async load(): Promise<VaultJournal | null> {
      const row: Stored | undefined = await access('readonly', store => store.get(id))
      if (!row) return null
      const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.iv, additionalData: new TextEncoder().encode(id) }, row.key, row.ciphertext)
      const journal = JSON.parse(new TextDecoder().decode(data)) as VaultJournal
      if (journal.version !== 1) throw new Error('This browser has an unsupported vault journal. Do not clear browser data.')
      return journal
    },
    async save(journal: VaultJournal) {
      const prior: Stored | undefined = await access('readonly', store => store.get(id))
      const key = prior?.key ?? await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(id) }, key, new TextEncoder().encode(JSON.stringify(journal)))
      await access('readwrite', store => store.put({ key, iv, ciphertext } satisfies Stored, id))
    },
  }
}

export function localVaultId(chain: number, pool: string, address: string, asset: VaultPaymentAsset = pageAsset()) {
  return asset + ':' + chain + ':' + pool.toLowerCase() + ':' + address.toLowerCase()
}

export async function markVaultActivityRead(id: string, entries: readonly string[]) {
  if (!navigator.locks || !entries.length) return
  await navigator.locks.request('veylora-hype:' + id, async () => {
    const store = vaultJournal(id)
    const journal = await store.load()
    if (!journal?.activity?.some(entry => !entry.read && entries.includes(entry.id))) return
    journal.activity = readPaymentActivity(journal.activity, entries)
    await store.save(journal)
    window.dispatchEvent(new Event(vaultActivityChanged))
  })
}
