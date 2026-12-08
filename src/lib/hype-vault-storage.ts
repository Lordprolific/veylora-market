import type { NoteExport, ReceiveKey } from '@gloamtrade/sdk'
import type { Address, Hex } from 'viem'

export type VaultJournal = {
  version: 1
  receive: ReceiveKey
  notes: NoteExport[]
  deliveryCursor?: number
  incoming?: { hash: Hex; ticket: string }[]
  paidInvoices?: string[]
  operation: {
    kind: 'deposit' | 'pay' | 'receive' | 'withdraw'
    target?: Hex
    input?: Hex
    hash?: Hex
    ticket?: string
    invoiceId?: string
    amount?: string
    recipient?: Address
  } | null
  outbox: { ticket: string; hash: Hex; invoiceId?: string }[]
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
      const tx = db.transaction('vaults', mode)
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
