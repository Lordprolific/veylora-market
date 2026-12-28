import type { Planner, Scenario } from './vault-series'
import { bindSwap, opposite, reviewQuote, checkSwapPlan, checkRecord, isFinal } from './private-swap'
import { buildSwapIntent, sendSwap, readSwapOutcome, relaySwapCall, buildSwapRefund, buildSwapExit, parseSwapRecovery, type SwapQuote, type SwapOutcome, type SwapRelayCall } from '@gloamtrade/sdk'
import { confirmPendingJournal, reviewedDeposit } from './vault-preflight'
import { makeFunds, checkFunds, threshold } from './funds'
import { nextRow, updateBook, canFund, type Change } from './payroll'
import { createRequest, recipientArgs } from './recipient-request'
import { verifyFunding } from './bridge-vault'
import { inspectLinks, applyClaimChecks, trackable } from './claim-status'
import { inspectClaim } from './claim-recovery'
import { publicRpc } from './public-rpc.ts'
import { vaultRead } from './vault-read'
import { testnetVaultApi } from './testnet-vault-route'
import {
  CIRCUIT_SHA256, GLOAM_ARTIFACTS_URL, PQ_ARTIFACTS, pqProver, pqWasmBackend, buildPrivateSendIntent, buildShieldBoundIntent, buildUnshieldIntent,
  cashOutFeeLive, decodeNotePackage, encodeNotePackage,
  ELYSIUM_LOG_RANGE_DEFAULT, generateReceiveKey, GloamRelayError, isReceiveTag, isSealedTicket,
  notePackageToExport, openSealedTicket, POOL_STATE_ABI,
  readDepositLimit, receiptInsertsCommitment, relayIntent, relayStatus,
  sealToReceiveTag, sweepChainFromClient, sweepReceivedNote, verifyPaymentNoteBinding,
  type GloamIntent, type NoteExport, type Prover,
} from '@gloamtrade/sdk'
import {
  createPublicClient, createWalletClient, custom, decodeEventLog, defineChain, erc20Abi, formatUnits, getAddress,
  isAddress, keccak256, parseAbi, type Address, type EIP1193Provider, type Hex,
} from 'viem'
import { HYPE_RPC, ELYSIUM_MAINNET_CHAIN_ID, type HypeVaultConfig } from './hype-vault-config'
import { validateInvoice, type VaultInvoice } from './hype-payment-links'
import { sdkPaymentCode, sdkReceiveTag, veyloraPaymentCode, veyloraReceiveTag } from './hype-vault-tags'
import { createGiveawayTicket, giveawayMode, readGiveawayTicket, validateClaimLock, type ClaimLockMode } from './vault-giveaway'
import { addPaymentActivity, vaultActivityChanged, type PaymentActivity } from './vault-activity'
import { depositCapacity, parseVaultPaymentAmount, vaultPaymentAssets } from './vault-payment-assets'
import { localVaultId, vaultJournal, type VaultJournal } from './hype-vault-storage'

export type VaultCommand =
  | { type: 'payout'; id:string; index:number; guard?:(row:import('./payroll').Payee)=>void }
  | { type: 'deposit'; amount: string; position?:{address:Address;provider:EIP1193Provider}; bridgeSource?: Hex; destination?: {raw:string; code:string} }
  | { type: 'pay'; amount: string; recipient: string; invoice?: VaultInvoice }
  | { type: 'giveaway'; amount: string; lock?: { mode: ClaimLockMode; code: string } }
  | { type: 'receive'; ticket: string; code?: string }
  | { type: 'withdraw'; commitment: string; recipient: string; positionCheck?:()=>Promise<void>;feeBps?:number }

const chain = defineChain({
  id: ELYSIUM_MAINNET_CHAIN_ID, name: 'Elysium Mainnet', testnet: false,
  nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: [HYPE_RPC] } },
})
const shieldBound = parseAbi(['function shieldBound(address asset, uint256 amount, bytes32 commitment, bytes proof) payable'])
const vaultEvents = parseAbi([
  'event Shielded(bytes32 indexed commitment, address indexed asset, uint256 amount, uint256 leafIndex, address indexed from)',
  'event Unshielded(bytes32 indexed nullifier, address indexed asset, address indexed to, uint256 amount)',
  'event Transferred(bytes32 indexed nullifier, bytes32[2] newCommitments)',
])
function hashOk(s: string): s is Hex { return /^0x[0-9a-f]{64}$/i.test(s) }
function safeProviderError(error: unknown) {
  let cause: unknown = error
  for (let i = 0; i < 6 && typeof cause === 'object' && cause !== null; i++) {
    if ('code' in cause && cause.code === 4001) return true
    cause = 'cause' in cause ? cause.cause : null
  }
  return false
}

async function pinned(file: string, expected: string) {
  const r = await fetch(GLOAM_ARTIFACTS_URL + '/' + file, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(90000) })
  if (!r.ok) throw new Error('Prover download failed.')
  const bytes = new Uint8Array(await r.arrayBuffer())
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b=>b.toString(16).padStart(2,'0')).join('')
  if (digest !== expected) throw new Error('Prover integrity check failed.')
  return bytes
}
let backendPromise: ReturnType<typeof pqWasmBackend> | undefined
async function getProver(circuit: 'shield' | 'transfer' | 'unshield'): Promise<Prover> {
  const artifact = PQ_ARTIFACTS.prover
  const backend = await (backendPromise ??= pinned(artifact.file, artifact.sha256).then(bytes => pqWasmBackend(bytes))
    .catch(error=>{ backendPromise = undefined; throw error }))
  const prove = pqProver({backend, circuit, load: async () => {
    const spec = PQ_ARTIFACTS.blob[circuit]
    const [blob, wasm] = await Promise.all([pinned(spec.file,spec.sha256), pinned(circuit+'.wasm', CIRCUIT_SHA256.wasm[circuit])])
    return {blob,wasm}
  }})
  return async input => {
    const output = await prove(input)
    if (!await backend.verify(circuit, output.proofBytes, output.publicSignals)) throw new Error('Local proof verification failed.')
    return output
  }
}

export async function readVeyloraCapacity(config: HypeVaultConfig) {
  const api = createPublicClient({ chain, transport: publicRpc(HYPE_RPC, 10_000) })
  if (await api.getChainId() !== chain.id) throw Error('Unexpected Vault network.')
  const token = vaultPaymentAssets.VEYLORA
  const [cap, decimals, symbol] = await Promise.all([
    readDepositLimit(api, config.pool, token.address),
    api.readContract({address: token.address, abi: erc20Abi, functionName: 'decimals'}),
    api.readContract({address: token.address, abi: erc20Abi, functionName: 'symbol'}),
  ])
  if (decimals !== token.decimals || symbol !== 'VEYLORA') throw Error('Unexpected Vault token.')
  return depositCapacity(cap, 'VEYLORA')
}

export function createHypeVault(config: HypeVaultConfig, account: Address, provider: EIP1193Provider | undefined, getRelayToken?: () => Promise<string | null>, allowFreshGiveawayVault = false) {
  const pool = getAddress(config.pool)
  const symbol = config.asset ?? 'HYPE'
  const meta = vaultPaymentAssets[symbol]
  const asset = meta.address
  const fmt = (units: bigint) => formatUnits(units, meta.decimals)
  const positiveAmount = (value: string) => parseVaultPaymentAmount(value.trim(), symbol).units
  const transport = publicRpc(HYPE_RPC, 20_000)
  const api = createPublicClient({ chain, transport, pollingInterval: 1_250 })
  const wallet = provider ? createWalletClient({ chain, account, transport: custom(provider, { retryCount: 0 }) }) : null
  const relayOptions = {url: config.relay, fetch: (async (input, init) => {
    if (input !== testnetVaultApi('hype-relay', symbol) || window.location.protocol !== 'https:') throw new Error('Unexpected mainnet relay.')
    return fetch(input, {...init, redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer', signal:AbortSignal.timeout(90000)})
  }) as typeof fetch}
  const relayReady = async () => {
    const state = (await relayStatus(relayOptions)).find(item => item.chainId === chain.id)
    if ((!state || (state as { asset?: string }).asset !== symbol ||
      (state as { pool?: string }).pool?.toLowerCase() !== pool.toLowerCase())) {
      throw new Error('The relay does not match this Vault. No funds moved.')
    }
    if (state?.lowBalance) throw new Error('The mainnet relay needs a gas top-up. Try again later.')
    if (state?.gasHigh) throw new Error('Mainnet gas is high right now. Try again shortly.')
    if (!state?.enabled || !state.relayer) throw new Error('The mainnet relay is busy or unavailable. Try again shortly.')

    return state
  }
  const ensureWallet = async () => {
    if (!wallet) throw new Error('Connect your original Elysium Mainnet wallet for this action.')
    const [current] = await wallet.getAddresses()
    if (current?.toLowerCase() !== account.toLowerCase() || await wallet.getChainId() !== chain.id) {
      throw new Error('Select this wallet account on Elysium Mainnet, then reconnect.')
    }
  }
  async function authorizePrivate() {
    if (wallet) await ensureWallet()
    else if (!config.hosted || !await getRelayToken?.()) throw new Error('Your verified Vault session has ended.')
  }
  const relay = async (intent: GloamIntent): Promise<Hex> => {
    if (intent.chainId !== chain.id || intent.exec?.poolAddress.toLowerCase() !== pool.toLowerCase()) throw new Error('Invalid mainnet vault target.')
    const hash = await relayIntent(intent, relayOptions)
    if (!hashOk(hash)) throw new Error('The relay did not return a valid transaction hash.')
    return hash
  }
  const id = localVaultId(chain.id, pool, account, symbol)
  const storage = vaultJournal(id)
  const tree = sweepChainFromClient(api, { pool, fromBlock: config.block, chunkSize: BigInt(ELYSIUM_LOG_RANGE_DEFAULT), concurrency: 2, retries: 1 })
  const check = async () => {
    const [id, code, latest] = await Promise.all([api.getChainId(), api.getCode({ address: pool }), api.getBlockNumber()])
    if (id !== chain.id || !code || code === '0x' || keccak256(code).toLowerCase() !== config.codeHash.toLowerCase() || config.block > latest) {
      throw new Error('The configured mainnet vault could not be verified. No funds moved.')
    }
  }
  async function exclusive<T>(action: () => Promise<T>): Promise<T> {
    if (!navigator.locks) throw new Error('This browser cannot safely coordinate vault activity across tabs. Use a current browser.')
    return navigator.locks.request(`veylora-hype:${id}`, action)
  }
  async function getJournal(): Promise<VaultJournal> {
    const existing = await storage.load()
    if (existing) return existing
    if (!wallet && !allowFreshGiveawayVault) throw new Error('This profile does not hold your private Vault. Open the browser where you set it up.')
    const created: VaultJournal = { version: 1, notes: [], receive: await generateReceiveKey({postQuantum:true}), operation: null, outbox: [] }
    await storage.save(created)
    return created
  }
  const state = (fn: 'isSpent' | 'commitmentSeen', value: Hex, blockNumber?: bigint) =>
    api.readContract({ address: pool, abi: POOL_STATE_ABI, functionName: fn, args: [value], blockNumber })
  const receipt = (hash: Hex) => api.waitForTransactionReceipt({ hash, confirmations: 2, timeout: 36_000 })
  function rememberPayment(j: VaultJournal, operation: NonNullable<VaultJournal['operation']>, hash?: Hex) {
    if (operation.payout && hash) {
      nextRow(j.payroll,operation.payout.id,operation.payout.index).hash=hash
    }
    if (hash && operation.kind === 'deposit' && operation.bridgeSource) {
      j.fundedBridges ??= []
      j.fundedBridges.push(operation.bridgeSource)
    }
    if (hash && (operation.kind === 'pay' || operation.kind === 'receive')) {
      const localNote = operation.kind === 'receive' ? j.notes.find(note => note.commitment === operation.target) : undefined
      const amount = operation.amount ?? localNote?.amountWei
      if (amount) j.activity = addPaymentActivity(j.activity, {
        id: hash, direction: operation.kind === 'pay' ? 'sent' : 'received',
        kind: operation.paymentKind ?? (operation.invoiceId ? 'invoice' : 'payment'),
        amount: fmt(BigInt(amount)), ...(symbol !== 'HYPE' ? { asset: symbol } : {}), at: Date.now(),
      })
    }
    if (operation.ticket && hash && !j.outbox.some(entry => entry.hash === hash)) {
      j.outbox.unshift({ payroll:!!operation.payout, ticket: operation.ticket, hash, invoiceId: operation.invoiceId, tracking: operation.tracking })
    }
    if (operation.invoiceId) {
      j.paidInvoices ??= []
      if (!j.paidInvoices.includes(operation.invoiceId)) j.paidInvoices.unshift(operation.invoiceId)
    }
  }
  async function deliver(op: NonNullable<VaultJournal['operation']>, hash: Hex) {
    if ((!op.invoiceId && !op.payout?.direct) || !op.ticket) return
    const r = await fetch(testnetVaultApi('hype-inbox', symbol), {method:'POST', credentials:'omit', redirect:'error',
      headers:{'Content-Type':'application/json'}, body:JSON.stringify({hash,ticket:op.ticket}),signal:AbortSignal.timeout(20000)})
    if (!r.ok) throw new Error('Payment confirmed. Refresh this Vault to retry encrypted delivery without paying again.')
    delete op.ticket
  }
  async function reconcile(j: VaultJournal) {
    const p = j.operation
    if (!p) return
    const tx = p.hash ? await api.getTransactionReceipt({ hash: p.hash }).catch(() => null) : null
    if (!tx || (await api.getBlockNumber()) < tx.blockNumber + 1n) return
    if (tx.status === 'reverted') { j.operation = null; await storage.save(j); return }
    if (!await checkOutcome(p, tx)) return
    if (p.hash) await deliver(p,p.hash)
    rememberPayment(j, p, p.hash)
    j.operation = null
    await storage.save(j)
    window.dispatchEvent(new Event(vaultActivityChanged))
    return p
  }
  async function checkOutcome(p: NonNullable<VaultJournal['operation']>, tx: Awaited<ReturnType<typeof receipt>>) {
    return tx.logs.some(log => {
      if (log.address.toLowerCase() !== pool.toLowerCase()) return false
      try {
        const event = decodeEventLog({ abi: vaultEvents, data: log.data, topics: log.topics })
        if ((p.kind === 'pay' || p.kind === 'receive') && event.eventName === 'Transferred') {
          return event.args.nullifier === p.input && !!p.target && receiptInsertsCommitment([log], pool, p.target)
        }
        if (p.kind === 'withdraw' && event.eventName === 'Unshielded') {
          return event.args.nullifier === p.input && event.args.asset.toLowerCase() === asset &&
            event.args.to.toLowerCase() === p.recipient?.toLowerCase() && event.args.amount.toString() === p.amount
        }
        if (p.kind === 'deposit' && event.eventName === 'Shielded') {
          return event.args.commitment === p.target && event.args.asset.toLowerCase() === asset &&
            event.args.from.toLowerCase() === (p.depositSender??account).toLowerCase() && event.args.amount.toString() === p.amount
        }
      } catch { return false }
      return false
    })
  }
  async function liveNotes(j: VaultJournal) {
    const reserved = new Set(j.swaps?.filter(x=>x.status==='pending').map(x=>x.record.spent.nullifier))
    const candidates = j.notes.filter(n => !reserved.has(n.nullifier) && n.asset.toLowerCase() === asset && BigInt(n.amountWei) > 0n)
    if (!candidates.length) return []
    const blockNumber = await api.getBlockNumber({ cacheTime: 0 })
    const notes = []
    // Bound the burst of RPC calls and read every note at the same height.
    for (let i = 0; i < candidates.length; i += 2) {
      notes.push(...await Promise.all(candidates.slice(i, i + 2).map(async note => {
        const [seen, spent] = await Promise.all([state('commitmentSeen', note.commitment, blockNumber), state('isSpent', note.nullifier, blockNumber)])
        return seen && !spent ? note : null
      })))
    }
    return notes.filter((n): n is NoteExport => n !== null)
  }

  // User-initiated check only. No relay or wallet submission.
  const checkClaim = () => exclusive(async () => {
    await authorizePrivate()
    await vaultRead('network', check)
    const j = await getJournal()
    const op = j.operation
    if (op?.kind !== 'receive') return 'changed'
    if (op.hash) {
      const confirmed = await reconcile(j)
      return confirmed ? 'received' : j.operation ? 'pending' : 'reverted'
    }
    const height = await api.getBlockNumber({ cacheTime: 0 })
    if (height <= config.block) return 'pending'
    const status = await inspectClaim(j, asset, height, state)
    if (status !== 'pending') {
      if (status === 'unsettled' && op.input && op.target) {
        j.unconfirmedClaims ??= []
        j.unconfirmedClaims.push({ input: op.input, target: op.target })
      }
      // The old output remains in liveNotes even if the relay lands late.
      // Only a deliberate new claim can submit another sweep of this input.
      j.operation = null
      await storage.save(j)
    }
    return status
  })

  function visibleLinks(j: VaultJournal) {
    return j.outbox.map(({hash,ticket,tracking,invoiceId,payroll}) => ({
      payroll,
      hash, invoiceId, tracked: !!tracking,
      ticket: giveawayMode(ticket) ? ticket : veyloraPaymentCode(ticket)
    }))
  }

  let cursor = 0
  async function syncClaims(unlock?: { hash: string; code: string }) {
    const j = await storage.load()
    if (!j) return
    const eligible = j.outbox.filter(trackable)
    if (cursor >= eligible.length) cursor = 0
    const entries = unlock ? j.outbox.filter(e => e.hash === unlock.hash && !e.invoiceId && giveawayMode(e.ticket))
      : eligible.slice(cursor, cursor + 10)
    if (!entries.length) return visibleLinks(j)
    if (!unlock) cursor += entries.length
    await check()
    const height = await api.getBlockNumber({cacheTime:0})
    if (height <= config.block) throw new Error('Vault status unavailable.')
    const checks = await inspectLinks(entries, height, async ticket => {
      const pkg = validatePaymentPackage(await readGiveawayTicket(ticket, unlock?.code))
      const note = await notePackageToExport(pkg)
      if (!await verifyPaymentNoteBinding(note)) throw new Error('Invalid giveaway.')
      return { nullifier: note.nullifier, amount: note.amountWei }
    }, (key,block) => state('isSpent',key,block))
    if (unlock && !checks.length) throw new Error('Could not verify this link. Check your answer and connection.')
    return exclusive(async () => {
      const current = await storage.load()
      if (!current) return
      if (applyClaimChecks(current,checks,symbol)) {
        await storage.save(current)
        window.dispatchEvent(new Event(vaultActivityChanged))
      }
      return visibleLinks(current)
    })
  }

  const refresh = () => exclusive(async () => {
    if (!wallet) await authorizePrivate()
    await vaultRead('network', check)
    const j = await getJournal()
    await reconcile(j)
    const [notes, fee] = await Promise.all([
      vaultRead('balance', () => liveNotes(j)),
      vaultRead('fee', () => cashOutFeeLive(api, pool, 10n ** BigInt(meta.decimals))),
    ])
    if (j.unconfirmedClaims?.length) {
      const remaining = j.unconfirmedClaims.filter(c => !notes.some(n => n.commitment === c.target))
      if (remaining.length !== j.unconfirmedClaims.length) {
        j.unconfirmedClaims = remaining
        await storage.save(j)
      }
    }
    return {
      receiveTag: veyloraReceiveTag(j.receive.tag), balance: fmt(notes.reduce((total, n) => total + BigInt(n.amountWei), 0n)),
      notes: notes.map(n => ({ commitment: n.commitment, amount: fmt(BigInt(n.amountWei)) })),
      swaps:j.swaps?.slice(0,5).map(({record,status})=>({status,escrow:record.escrow,hash:record.info.sent?.hash,
        amount:fmt(BigInt(record.spent.amount)),destination:account})),
      scenarios:j.scenarios, payroll:j.payroll, feeBps: fee.feeBps, pending: j.operation?.kind ?? null, outbox: visibleLinks(j),
    }
  })

  function mutations(j: VaultJournal) {
    const save = () => storage.save(j)
    const saveHash = async (hash: Hex) => {
      if (!j.operation) throw new Error('Local transaction record is missing.')
      j.operation.hash = hash
      await save()
    }
    const keep = (note: NoteExport) => { if (!j.notes.some(n => n.commitment === note.commitment)) j.notes.push(note) }
    // Codes from our relay that guarantee the request was never submitted.
    async function relayWithJournal(intent: GloamIntent, beforeSend?:()=>void) {
      await confirmPendingJournal(storage, j)
      try { await authorizePrivate(); beforeSend?.() }
      catch (error) { j.operation = null; await save(); throw error }
      try { return await relay(intent) }
      catch (error) {
        if (error instanceof GloamRelayError && ['rejected', 'invalid_proof', 'relay_busy', 'relay_paused', 'relay_unavailable'].includes(error.code)) {
          j.operation = null
          await save()
        }
        throw error
      }
    }
    const finalize = async (hash: Hex) => {
      await saveHash(hash)
      const result = await receipt(hash).catch(() => {
        throw new Error('Transaction submitted. Confirmation is pending. Refresh your Vault to check its status before starting another payment.')
      })
      if (result.status !== 'success') {
        j.operation = null
        await save()
        throw new Error('The mainnet transaction reverted. No balance was credited.')
      }
      const op = j.operation
      if (!op || !await checkOutcome(op, result)) throw new Error('The transaction did not verify against this vault. No payment was credited.')
      await deliver(op,hash)
      rememberPayment(j, op, hash)
      j.operation = null
      await save()
      window.dispatchEvent(new Event(vaultActivityChanged))
    }
    return { save, keep, saveHash, relayWithJournal, finalize }
  }
  function validatePaymentPackage(clear: string) {
    const decoded = decodeNotePackage(clear)
    if (decoded.chainId !== chain.id || decoded.pool.toLowerCase() !== pool.toLowerCase() ||
        decoded.asset.toLowerCase() !== asset || BigInt(decoded.amountWei) <= 0n) {
      throw new Error('This payment is not for the Veylora ' + symbol + ' mainnet vault.')
    }
    return decoded
  }
  async function secureNote(j: VaultJournal, clear: string, paymentKind: PaymentActivity['kind']) {
    const { save, keep, saveHash, relayWithJournal, finalize } = mutations(j)
    const note = await notePackageToExport(validatePaymentPackage(clear))
    const result = await sweepReceivedNote({
      note, poolAddress: pool, chainId: chain.id, chain: tree, prove: await getProver('transfer'),
      beforeSubmit: async (fresh) => {
        await authorizePrivate()
        keep(fresh)
        j.operation = { kind: 'receive', target: fresh.commitment, input: note.nullifier, amount: note.amountWei, paymentKind }
        await save()
      },
      submit: async intent => { const hash = await relayWithJournal(intent); await saveHash(hash); return hash },
    })
    if (result.hash && hashOk(result.hash) && j.operation?.kind === 'receive' && !j.operation.hash) {
      await saveHash(result.hash)
    }
    if (result.status === 'already_spent') return null
    if (!result.final || !result.hash || !result.freshNote) throw new Error(j.operation ? 'The claim has not been verified. Refresh before continuing.' : 'The claim did not complete. Check the payment code and relay, then try again.')
    await finalize(result.hash)
    return result.freshNote
  }
  const balanceEntry = (note: NoteExport) => ({
    amount: fmt(BigInt(note.amountWei)), commitment: note.commitment,
  })

  // Every Vault downloads the same encrypted feed by an opaque sequence number.
  // Never send a receive tag, invoice, session, account, or decryption result.
  const syncIncoming = () => exclusive(async () => {
    if (!config.hosted || window.location.protocol !== 'https:') return null
    const j = await getJournal()
    if (j.operation) await check()
    const confirmed = await reconcile(j)
    if (confirmed?.kind === 'receive') {
      const note = j.notes.find(n=>n.commitment === confirmed.target)
      if (note) return balanceEntry(note)
    }
    if (j.operation) return null
    j.incoming ??= []
    if (j.incoming.length < 72) {
      const response = await fetch(testnetVaultApi('hype-inbox', symbol) + (symbol === 'HYPE' ? '?' : '&') + 'after=' + (j.deliveryCursor ?? 0), {
        redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(10_000),
      })
      if (!response.ok) return null
      const feed = await response.json()
      if (feed.pool !== pool.toLowerCase() || !Array.isArray(feed.entries) || feed.entries.length > 24) return null
      let after = j.deliveryCursor ?? 0
      for (const row of feed.entries) {
        if (!Number.isInteger(row?.id) || row.id <= after || !hashOk(row.tx_hash) ||
            !sdkPaymentCode(row.ticket) || !isSealedTicket(row.ticket)) throw new Error('Invalid private inbox response.')
        const clear = await openSealedTicket(row.ticket, j.receive).catch(() => null)
        if (clear) {
          try { validatePaymentPackage(clear); j.incoming.push({ hash: row.tx_hash, ticket: row.ticket }) }
          catch { /* Ignore data that is not a note for this pool and chain. */ }
        }
        after = row.id
      }
      if (after !== j.deliveryCursor && feed.entries.length) {
        j.deliveryCursor = after
        await storage.save(j)
      }
    }
    if (!j.incoming.length) return null
    await check()
    const height = await api.getBlockNumber({ cacheTime: 0 })
    const remove = async (hash: Hex) => {
      j.incoming = j.incoming?.filter(row => row.hash !== hash)
      await storage.save(j)
    }
    for (const row of [...j.incoming]) {
      const tx = await api.getTransactionReceipt({ hash: row.hash }).catch(() => null)
      if (!tx || height <= tx.blockNumber) continue
      if (tx.status !== 'success') { await remove(row.hash); continue }
      const clear = await openSealedTicket(row.ticket, j.receive)
      const decoded = validatePaymentPackage(clear)
      if (!receiptInsertsCommitment(tx.logs, pool, decoded.commitment)) { await remove(row.hash); continue }
      const note = await notePackageToExport(decoded)
      if (!await verifyPaymentNoteBinding(note) || await state('isSpent', note.nullifier, height)) { await remove(row.hash); continue }
      await authorizePrivate()
      await relayReady()
      const secured = await secureNote(j, clear, 'payment')
      await remove(row.hash)
      return secured ? balanceEntry(secured) : null
    }
    return null
  })

  const requestDeposit = (value:string) => exclusive(async () => {
    if (!wallet || symbol !== 'HYPE') throw Error('Connect your HYPE Vault wallet.')
    const { units, canonical } = parseVaultPaymentAmount(value.trim(), 'HYPE')
    await ensureWallet()
    await check()
    await relayReady()
    const j = await getJournal()
    if (j.operation) throw Error('Finish your pending Vault operation first.')
    const intent = await buildShieldBoundIntent({ chainId:chain.id, poolAddress:pool, asset,
      amountWei:units, client:api, prover:await getProver('shield') })
    const { note } = intent
    const args = reviewedDeposit(intent, chain.id, pool, symbol, units)
    const record = { secret:note.secret, nullifier:note.nullifier, commitment:note.commitment, amountWei:units.toString(), asset }
    const request = createRequest(pool,canonical,note.commitment,args[3])
    await ensureWallet()
    j.notes.push(record)
    await storage.save(j)
    const saved = (await storage.load())?.notes.find(n => n.commitment === note.commitment)
    if (!saved || saved.secret !== record.secret || saved.nullifier !== record.nullifier ||
        saved.amountWei !== record.amountWei || saved.asset !== asset || !await verifyPaymentNoteBinding(saved))
      throw Error('Could not recover your Vault note. No request was shared.')
    await ensureWallet()
    return request
  })

  const editPayroll = (action:Change) => exclusive(async()=>{
    if (!wallet) throw Error('Connect your wallet first.')
    await authorizePrivate()
    const j=await getJournal()
    if(j.operation) throw Error('Resolve the pending Vault operation first.')
    updateBook(j.payroll??={plans:[],batches:[]},action,symbol)
    await storage.save(j)
    return j.payroll
  })
  const run = (request: VaultCommand) => exclusive(async () => {
    await check()
    const j = await getJournal()
    await reconcile(j)
    if (j.operation) throw new Error('A transaction needs reconciling. Refresh before continuing; do not clear browser data.')
    const beforeSend=request.type==='payout'&&request.guard
      ? ()=>request.guard!(nextRow(j.payroll,request.id,request.index)) : undefined
    beforeSend?.()
    const payout=request.type==='payout'?{id:request.id,index:request.index}:undefined
    function resolve(request: VaultCommand):Exclude<VaultCommand,{type:'payout'}>{
      if(request.type!=='payout') return request
      const row=nextRow(j.payroll,request.id,request.index)
      return row.destination==='LINK'?{type:'giveaway',amount:row.amount}:{type:'pay',amount:row.amount,recipient:row.destination}
    }
    const command=resolve(request)
    if (!wallet && command.type !== 'receive' && !(command.type === 'pay' && command.invoice)) {
      throw new Error('Connect your original Elysium Mainnet wallet for this action.')
    }
    await authorizePrivate()
    const { save, keep, relayWithJournal, finalize } = mutations(j)
    if (command.type === 'deposit') {
      if (!wallet) throw new Error('Connect your original Elysium Mainnet wallet to deposit.')
      if (command.destination && !command.bridgeSource) throw Error('Verify your bridge transfer first.')
      if (command.bridgeSource !== undefined) {
        if (symbol !== 'HYPE') throw Error('This bridge only supports HYPE.')
        await verifyFunding(command.bridgeSource, account, positiveAmount(command.amount), j.fundedBridges ?? [])
      }
      await relayReady() // Don't take deposits while the mainnet vault has no working exit path.
      const amount = positiveAmount(command.amount)
      const cap = await readDepositLimit(api, pool, asset)
      const available = depositCapacity(cap, symbol)
      if (available === 0n) throw new Error('Deposits are currently unavailable for ' + symbol + '.')
      if (amount > available) {
        throw new Error('The Vault currently accepts up to ' + fmt(available) + ' ' + symbol + ' per deposit.')
      }
      // The separate signer only funds a local commitment. No Vault address goes in calldata.
      const sender=command.position?.address??account
      if(command.position&&(command.destination||command.bridgeSource||symbol==='VEYLORA'||!isAddress(sender)||
        sender.toLowerCase()===account.toLowerCase()||BigInt(sender)===0n))throw Error('Select a separate funding account.')
      const source=command.position?createWalletClient({chain,account:sender,transport:custom(command.position.provider,{retryCount:0})}):wallet
      const ensureSource=async()=>{
        await ensureWallet()
        if(command.position&&((await source.getAddresses())[0]?.toLowerCase()!==sender.toLowerCase()||await source.getChainId()!==chain.id))
          throw Error('Select the separate funding account on Elysium.')
      }
      await ensureSource()
      const value = symbol === 'HYPE' ? amount : 0n
      if (await api.getBalance({ address: sender }) <= value) throw new Error('Your wallet needs HYPE for network gas.')
      if (symbol !== 'HYPE' && await api.readContract({ address: asset, abi: erc20Abi, functionName: 'balanceOf', args: [sender] }) < amount) {
        throw new Error('Your wallet does not have enough ' + symbol + '.')
      }
      const intent = command.destination ? null : await buildShieldBoundIntent({ chainId: chain.id, poolAddress: pool, asset, amountWei: amount, client: api, prover: await getProver('shield') })
      const args = intent ? reviewedDeposit(intent, chain.id, pool, symbol, amount)
        : recipientArgs(command.destination!.raw,command.destination!.code,pool,amount)
      if (!intent && await state('commitmentSeen', args[2])) throw Error('This request is already funded. Do not pay twice.')
      await ensureSource()
      if (symbol !== 'HYPE') {
        const allowance = () => api.readContract({ address: asset, abi: erc20Abi, functionName: 'allowance', args: [sender, pool] })
        if (await allowance() < amount) {
          const currentLimit = symbol === 'VEYLORA'
            ? await readVeyloraCapacity(config)
            : depositCapacity(await readDepositLimit(api, pool, asset), symbol)
          if (currentLimit < amount)
            throw Error('Vault capacity changed. No approval was requested.')
          const approval = await api.simulateContract({ account:sender, address: asset, abi: erc20Abi, functionName: 'approve', args: [pool, amount] })
          if (!approval.result) throw new Error('The ' + symbol + ' contract rejected approval.')
          await ensureSource()
          const approved = await receipt(await source.writeContract(approval.request))
          if (approved.status !== 'success' || await allowance() < amount) throw new Error(symbol + ' allowance was not confirmed. No deposit was sent.')
        }
      }
      if (command.bridgeSource||command.position) {
        const [gas, price, balance] = await Promise.all([
          api.estimateContractGas({ account:sender, address: pool, abi: shieldBound, functionName: 'shieldBound', args, value }),
          api.getGasPrice(), api.getBalance({address: sender}),
        ])
        if (value + gas * price * 12n / 10n > balance)
          throw Error('Reduce your deposit to leave HYPE for Elysium gas.')
      }
      await api.simulateContract({ account:sender, address: pool, abi: shieldBound, functionName: 'shieldBound', args, value })
      await ensureSource()
      if (intent) keep({ secret: intent.note.secret, nullifier: intent.note.nullifier, commitment: intent.note.commitment, amountWei: amount.toString(), asset })
      j.operation = { kind: 'deposit', depositSender:command.position?.address, bridgeSource: command.bridgeSource, target: args[2], amount: amount.toString() }
      await save()
      await confirmPendingJournal(storage, j)
      try { await ensureSource() }
      catch (error) { j.operation = null; await save(); throw error }
      let hash: Hex
      try {
        hash = await source.writeContract({ address: pool, abi: shieldBound, functionName: 'shieldBound', args, value })
      } catch (error) {
        if (safeProviderError(error)) { j.operation = null; await save(); throw new Error('Deposit cancelled in your wallet.') }
        throw new Error('The wallet did not confirm submission. Do not retry until it has been checked.')
      }
      await finalize(hash)
      return 'Deposit confirmed.'
    }
    if (command.type === 'pay' || command.type === 'giveaway') {
      if (command.type === 'giveaway' && command.lock) validateClaimLock(command.lock)
      await relayReady()
      const invoice = command.type === 'pay' ? command.invoice : undefined
      const amount = positiveAmount(command.amount)
      if (invoice && command.type === 'pay') {
        validateInvoice(invoice, pool, Date.now(), [symbol])
        if (invoice.amount !== command.amount || invoice.recipient !== command.recipient ||
            (j.paidInvoices?.includes(invoice.id) || j.outbox.some(entry => entry.invoiceId === invoice.id))) {
          throw new Error('This browser already paid this request, or its payment details changed.')
        }
      }

      const tag = command.type === 'pay' ? sdkReceiveTag(command.recipient.trim()) : null
      if (command.type === 'pay' && (!tag || !isReceiveTag(tag))) throw new Error('Enter the recipient’s Veylora receive tag.')
      const notes = await liveNotes(j)
      if(payout && !canFund(j.payroll!.batches.find(b=>b.id===payout.id)!.rows,notes.map(n=>n.amountWei),symbol))
        throw Error('Confirmed Vault entries cannot cover the remaining rows in order. Check your deposits.')
      const input = notes.filter(n => BigInt(n.amountWei) >= amount).sort((a, b) => BigInt(a.amountWei) < BigInt(b.amountWei) ? -1 : 1)[0]
      if (!input) throw new Error('No single confirmed deposit covers this payment. Make a smaller payment.')
      const path = await vaultRead('pool history', () => tree.pathForCommitment(input.commitment))
      if (!path) throw new Error('The pool has not indexed this balance yet. Try refreshing.')
      const intent = await buildPrivateSendIntent({ chainId: chain.id, poolAddress: pool, asset, path,
        secretHex: input.secret, amountInWei: BigInt(input.amountWei), amountPayWei: amount, prove: await getProver('transfer') })
      const notePackage = encodeNotePackage({ ...intent.paymentNote, pool, chainId: chain.id })
      const ticket = command.type === 'giveaway' ? await createGiveawayTicket(notePackage, command.lock)
        : await sealToReceiveTag(notePackage, tag!)
      await authorizePrivate()
      if (invoice) validateInvoice(invoice, pool, Date.now(), [symbol])
      keep(intent.changeNote)
      j.operation = { kind: 'pay', payout:payout && {...payout,direct:command.type==='pay'}, input: input.nullifier, target: intent.paymentNote.commitment, ticket,
        tracking: invoice ? undefined : { nullifier: intent.paymentNote.nullifier, amount: amount.toString() }, invoiceId: invoice?.id,
        amount: amount.toString(), paymentKind: payout ? 'payment' : invoice ? 'invoice' : command.type === 'giveaway' ? 'giveaway' : 'payment' }
      await save()
      await finalize(await relayWithJournal(intent,beforeSend))
      if (invoice) return 'Invoice paid. The payment will appear automatically when the recipient opens their Vault.'
      if (command.type === 'giveaway') return 'Giveaway confirmed. Copy its claim link below.'
      return 'Transfer confirmed. Share the encrypted code with the recipient so they can claim it.'
    }
    if (command.type === 'receive') {
      const ticket = sdkPaymentCode(command.ticket.trim())
      let clear: string
      if (giveawayMode(command.ticket)) clear = await readGiveawayTicket(command.ticket, command.code)
      else {
        if (!ticket || !isSealedTicket(ticket)) throw new Error('Enter the encrypted payment code shared by the payer.')
        clear = await openSealedTicket(ticket, j.receive)
      }
      validatePaymentPackage(clear)
      await relayReady()
      if (!await secureNote(j, clear, giveawayMode(command.ticket) ? 'giveaway' : 'payment')) throw new Error('This payment has already been claimed or spent.')
      return 'Payment received and secured in your private balance.'
    }
    await relayReady()
    if (!isAddress(command.recipient)||BigInt(command.recipient)===0n||[asset,pool].some(v=>v.toLowerCase()===command.recipient.toLowerCase())) throw new Error('Enter a valid Elysium mainnet withdrawal address.')
    const note = (await liveNotes(j)).find(n => n.commitment === command.commitment)
    if (!note) throw new Error('Choose an available balance entry.')
    const path = await vaultRead('pool history', () => tree.pathForCommitment(note.commitment))
    if (!path) throw new Error('This entry has not been indexed yet.')
    const intent = await buildUnshieldIntent({ chainId: chain.id, poolAddress: pool, asset, path,
      secretHex: note.secret, amountWei: BigInt(note.amountWei), to: getAddress(command.recipient), prove: await getProver('unshield'), client: api })
    await ensureWallet()
    await command.positionCheck?.()
    if(command.feeBps!==undefined&&(await cashOutFeeLive(api,pool,BigInt(note.amountWei))).feeBps!==command.feeBps)
      throw Error('Withdrawal fee changed. Refresh and review the amount again.')
    j.operation = { kind: 'withdraw', input: note.nullifier, amount: note.amountWei, recipient: getAddress(command.recipient) }
    await save()
    await finalize(await relayWithJournal(intent))
    return 'Public withdrawal confirmed.'
  })
  const reconcileHash = (value: string) => exclusive(async () => {
    if (!wallet) await authorizePrivate()
    if (!hashOk(value)) throw new Error('Enter a valid Elysium Mainnet transaction hash.')
    await check()
    const j = await getJournal()
    if (!j.operation) return
    const tx = await receipt(value)
    if (tx.status !== 'success' || !await checkOutcome(j.operation, tx)) {
      throw new Error('That transaction did not confirm this operation.')
    }
    j.operation.hash = value
    await storage.save(j)
    await reconcile(j)
  })
  const funds = (amount:string,verifier:string,raw?:string)=>exclusive(async()=>{
    await authorizePrivate()
    await check()
    const terms={pool,symbol,chainId:chain.id,amount,verifier}
    const minimum=threshold(terms)
    const valid=async(root:Hex,inputs:Hex[])=>{
      const blockNumber=await api.getBlockNumber({cacheTime:0})
      const known=await api.readContract({address:pool,abi:parseAbi(['function isKnownRoot(bytes32) view returns (bool)']),functionName:'isKnownRoot',args:[root],blockNumber})
      return known && (await Promise.all(inputs.map(n=>state('isSpent',n,blockNumber)))).every(v=>v===false)
    }
    if(raw!==undefined)return checkFunds(raw,terms,pinned,valid)
    const j=await getJournal()
    if(j.operation)throw Error('Resolve your pending payment first.')
    const all=(await liveNotes(j)).sort((a,b)=>BigInt(a.amountWei)>BigInt(b.amountWei)?-1:1)
    let sum=0n
    const chosen=[]
    for(const n of all.slice(0,4)){
      chosen.push(n)
      sum+=BigInt(n.amountWei)
      if(sum>=minimum)break
    }
    if(sum<minimum)throw Error('Up to four confirmed balances must cover this minimum.')
    const notes=await Promise.all(chosen.map(async n=>{
      const path=await tree.pathForCommitment(n.commitment)
      if(!path)throw Error('Vault indexing in progress. Retry later.')
      return {secretHex:n.secret,amount:BigInt(n.amountWei),path}
    }))
    return makeFunds(terms,notes,pinned,valid)
  })
  // Serialize opposite directions before locking either asset journal.
  const swap = (commitment:Hex, quote:SwapQuote, active:()=>boolean) =>
    navigator.locks.request('veylora-swap:'+pool+account.toLowerCase(),()=>exclusive(async()=>{
      if(symbol==='VEYLORA') throw Error('This asset has no private swap route.')
      await ensureWallet()
      await check()
      const journal=await getJournal()
      if(journal.operation||journal.swaps?.some(x=>!isFinal(x.status))) throw Error('Check your outstanding Vault operation first.')
      const input=(await liveNotes(journal)).find(n=>n.commitment===commitment)
      if(!input) throw Error('This balance entry is no longer available.')
      const amount=BigInt(input.amountWei)
      reviewQuote(quote,symbol,amount)
      const dest=opposite(symbol)
      const path=await tree.pathForCommitment(commitment)
      if(!path) throw Error('Balance entry not yet indexed. Refresh and try again.')
      const status=await relayReady()
      const intent=await buildSwapIntent({
        client:api,chainId:chain.id,pool,via:'relay',relayStatus:status,quote,path,
        note:{secretHex:input.secret,amountWei:amount,asset},assetOut:vaultPaymentAssets[dest].address,
        shieldProver:await getProver('shield'),unshieldProver:await getProver('unshield')
      })
      checkSwapPlan(intent,quote,symbol)
      bindSwap(intent,input,symbol)
      if(!await verifyPaymentNoteBinding(intent.recovery.out)||!await verifyPaymentNoteBinding(intent.recovery.refund))
        throw Error('Could not verify swap recovery notes. Nothing submitted.')
      if(!active())throw Error('Vault changed. Nothing submitted.')
      const otherId=localVaultId(chain.id,pool,account,dest)
      const other=vaultJournal(otherId)
      // Write both possible outputs before sending. liveNotes only counts on-chain commitments.
      await navigator.locks.request('veylora-hype:'+otherId,async()=>{
        const destJournal:VaultJournal=await other.load()??{
          version:1,notes:[],receive:await generateReceiveKey({postQuantum:true}),operation:null,outbox:[]
        }
        const output=intent.recovery.out
        destJournal.notes.push(output)
        await other.save(destJournal)
        if(!(await other.load())?.notes.some(n=>JSON.stringify(n)===JSON.stringify(output)))
          throw Error('Could not save the receiving Vault entry. Nothing submitted.')
      })
      const row={record:intent.recovery,status:'pending' as SwapOutcome['state']}
      journal.notes.push(row.record.refund)
      ;(journal.swaps??=[]).unshift(row)
      await sendSwap({intent,client:api,wait:false,save:async recovery=>{
        row.record=recovery
        await storage.save(journal)
        const saved=await storage.load()
        if(!saved||JSON.stringify(saved)!==JSON.stringify(journal)) throw Error('Check your Vault storage and swap status.')
      },submit:async call=>{
        await ensureWallet()
        if(!active()) throw Error('Vault session changed. Check swap status.')
        return submitSwap(call)
      }})
    }))

  async function submitSwap(call:SwapRelayCall){
    try {
      const hash=await relaySwapCall(call,relayOptions)
      if(hashOk(hash)) return hash
    } catch { /* A timeout may follow acceptance. Keep all recovery data. */ }
    throw Error('No swap confirmation. Check swap status here before trying anything else.')
  }
  const recoverSwap=(escrow:Address,action:'check'|'refund'|'exit',active:()=>boolean)=>exclusive(async()=>{
    if(symbol==='VEYLORA') throw Error('Unsupported Vault.')
    await ensureWallet()
    await check()
    const j=await getJournal()
    const row=j.swaps?.find(x=>x.record.escrow===escrow)
    if(!row) throw Error('Open the original browser and wallet.')
    const record=parseSwapRecovery(row.record)
    checkRecord(record,symbol)
    const outcome=await readSwapOutcome(api,record)
    row.status=outcome.state
    await storage.save(j)
    if(action==='check')return
    if(action==='refund'&&outcome.state!=='refund_ready'||action==='exit'&&outcome.state!=='exit_ready')
      throw Error('Swap state changed. Review the new status.')
    const call=action==='refund'?await buildSwapRefund(record,{client:api,shieldProver:await getProver('shield')})
      :await buildSwapExit(record,{client:api,to:account})
    await ensureWallet()
    if(!active()) throw Error('Vault session changed.')
    await submitSwap(call.relay)
  })
  const saveScenario=(kind:Planner, draft:Scenario|null)=>exclusive(async()=>{
    await ensureWallet()
    const journal=await getJournal()
    const scenarios=journal.scenarios??={}
    if(draft) scenarios[kind]=draft
    else delete scenarios[kind]
    await storage.save(journal)
    return scenarios
  })
  return { owner:account, saveScenario, swap, recoverSwap, funds, editPayroll, requestDeposit, refresh, run, syncClaims, checkClaim, reconcileHash, syncIncoming, sessionOnly: !wallet }
}

export type HypeVault = ReturnType<typeof createHypeVault>
export type HypeVaultSnapshot = Awaited<ReturnType<HypeVault['refresh']>>
