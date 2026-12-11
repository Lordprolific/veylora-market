import { isUsdcVaultPage, testnetVaultApi } from './testnet-vault-route'
import {
  artifactProver, buildPrivateSendIntent, buildShieldBoundIntent, buildUnshieldIntent,
  cashOutFeeLive, circuitArtifactFiles, circuitArtifactUrls, decodeNotePackage, encodeNotePackage,
  ELYSIUM_LOG_RANGE_DEFAULT, generateReceiveKey, GloamRelayError, isReceiveTag, isSealedTicket,
  notePackageToExport, openSealedTicket, POOL_STATE_ABI,
  readDepositLimit, receiptInsertsCommitment, relayIntent, relayStatus,
  sealToReceiveTag, sweepChainFromClient, sweepReceivedNote, verifyPaymentNoteBinding,
  type GloamIntent, type NoteExport, type Prover,
} from '@gloamtrade/sdk'
import {
  createPublicClient, createWalletClient, custom, decodeEventLog, defineChain, erc20Abi, fallback, formatUnits, getAddress,
  http, isAddress, keccak256, parseAbi, type Address, type EIP1193Provider, type Hex,
} from 'viem'
import { HYPE_RPC, HYPE_TEST_CHAIN_ID, type HypeVaultConfig } from './hype-vault-config'
import { validateInvoice, type VaultInvoice } from './hype-payment-links'
import { sdkPaymentCode, sdkReceiveTag, veyloraPaymentCode, veyloraReceiveTag } from './hype-vault-tags'
import { createGiveawayTicket, giveawayMode, readGiveawayTicket, validateClaimLock, type ClaimLockMode } from './vault-giveaway'
import { addPaymentActivity, vaultActivityChanged, type PaymentActivity } from './vault-activity'
import { parseVaultPaymentAmount, vaultPaymentAssets } from './vault-payment-assets'
import { localVaultId, vaultJournal, type VaultJournal } from './hype-vault-storage'

export type VaultCommand =
  | { type: 'deposit'; amount: string }
  | { type: 'pay'; amount: string; recipient: string; invoice?: VaultInvoice }
  | { type: 'giveaway'; amount: string; lock?: { mode: ClaimLockMode; code: string } }
  | { type: 'receive'; ticket: string; code?: string }
  | { type: 'withdraw'; commitment: string; recipient: string }

const chain = defineChain({
  id: HYPE_TEST_CHAIN_ID, name: 'Elysium Testnet', testnet: true,
  nativeCurrency: { name: 'Test HYPE', symbol: 'HYPE', decimals: 18 },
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

const proverCache = new Map<string, Promise<Prover>>()
function getProver(circuit: 'shield' | 'transfer' | 'unshield'): Promise<Prover> {
  const prior = proverCache.get(circuit)
  if (prior) return prior
  const files = circuitArtifactFiles(circuit, 'production')
  const urls = circuitArtifactUrls(circuit, HYPE_TEST_CHAIN_ID)
  const verified = async (url: string, expected: string) => {
    const result = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(45_000) })
    if (!result.ok) throw new Error('A proving file could not load.')
    const bytes = await result.arrayBuffer()
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('')
    if (digest !== expected) throw new Error('A proving file failed integrity verification.')
    return bytes
  }
  const work = Promise.all([verified(urls.wasm, files.sha256.wasm), verified(urls.zkey, files.sha256.zkey)]).then(([wasm, zkey]) => {
    return async (input: Parameters<Prover>[0]) => {
      const w = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }))
      const z = URL.createObjectURL(new Blob([zkey], { type: 'application/octet-stream' }))
      try { return await artifactProver({ wasm: w, zkey: z })(input) }
      finally { URL.revokeObjectURL(w); URL.revokeObjectURL(z) }
    }
  }).catch(error => { proverCache.delete(circuit); throw error })
  proverCache.set(circuit, work)
  return work
}

export function createHypeVault(config: HypeVaultConfig, account: Address, provider: EIP1193Provider | undefined, getRelayToken?: () => Promise<string | null>, allowFreshGiveawayVault = false) {
  const pool = getAddress(config.pool)
  const symbol = config.asset ?? 'HYPE'
  const meta = vaultPaymentAssets[symbol]
  const asset = meta.address
  const fmt = (units: bigint) => formatUnits(units, meta.decimals)
  const positiveAmount = (value: string) => parseVaultPaymentAmount(value.trim(), symbol).units
  // Only public chain reads use this failover. The wallet and relay retain
  // their own signing transports; neither replays a submitted transaction.
  const transport = symbol === 'USDC'
    ? fallback([
      http(HYPE_RPC, {timeout: 6_000, retryCount:0}),
      http('https://rpc-elysium-testnet.t.conduit.xyz', {timeout: 9_000, retryCount:0}),
    ], {retryCount:0})
    : http(HYPE_RPC, {timeout:20_000,retryCount:1})
  const api = createPublicClient({ chain, transport, pollingInterval: 1_250 })
  const wallet = provider ? createWalletClient({ chain, account, transport: custom(provider) }) : null
  const previewKey = config.hosted ? String((isUsdcVaultPage() ? import.meta.env.VITE_USDC_TESTNET_RELAY_PASS_VERIFY_JWK : import.meta.env.VITE_HYPE_RELAY_PASS_VERIFY_JWK) ?? '') : ''
  type CachedPass = { message: string; signature: string }
  const passCache = previewKey ? `veylora-relay-passes-v1:${pool.toLowerCase()}:${previewKey}` : ''
  let volatilePasses: CachedPass[] = []
  let memoryOnly = false
  function readPasses(): CachedPass[] {
    if (!passCache) return []
    if (memoryOnly) return volatilePasses
    try {
      const items = JSON.parse(localStorage.getItem(passCache) ?? '[]')
      return Array.isArray(items) ? items.slice(0,4).filter(p =>
        typeof p?.message === 'string' && /^[a-f0-9]{100,400}$/.test(p.message) &&
        typeof p?.signature === 'string' && /^[a-f0-9]{768}$/.test(p.signature)) : []
    } catch { return volatilePasses }
  }
  function writePasses(passes: CachedPass[]) {
    volatilePasses = passes
    try { localStorage.setItem(passCache, JSON.stringify(passes)) } catch { memoryOnly = true }
  }
  async function passLock<T>(work: () => Promise<T>): Promise<T> {
    return navigator.locks ? navigator.locks.request(passCache, work) : work()
  }
  // Caller holds the cache lock for the refill and (when sending) removal.
  const ensurePasses = async () => {
    if (readPasses().length) return

    const token = await getRelayToken?.()
    if (!token) throw new Error('Verify your test wallet before requesting relay passes.')
    const { blindRelayPass, passSigningAlgorithm } = await import('./hype-relay-pass')
    const key = await crypto.subtle.importKey('jwk', JSON.parse(previewKey), passSigningAlgorithm, true, ['verify'])
    const batch = await Promise.all(Array.from({ length: 4 }, () => blindRelayPass(key, pool.toLowerCase())))
    const response = await fetch(testnetVaultApi('hype-relay-pass'), {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ blinded: batch.map(pass => pass.blinded) }),
      redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(20_000),
    })
    const result = await response.json()
    if (!response.ok || !Array.isArray(result.signatures) || result.signatures.length !== batch.length) {
      throw new Error(typeof result.error === 'string' ? result.error : 'Relay passes are unavailable.')
    }
    writePasses(await Promise.all(batch.map((pass, i) => pass.finalize(result.signatures[i]))))
  }
  const relayOptionsFor = (delivery?: string) => ({ url: config.relay, fetch: (async (input, init) => {
    const headers = new Headers(init?.headers)
    let body = init?.body
    if (config.hosted) {
      if (input !== testnetVaultApi('hype-relay') || window.location.protocol !== 'https:') throw new Error('Expected the same-origin test relay.')
      if (previewKey) {
        headers.delete('Authorization')
        if (init?.method === 'POST') {
          try {
            if (typeof body !== 'string') throw new Error('Invalid relay request.')
            const payload = JSON.parse(body)
            const pass = await passLock(async () => {
              await ensurePasses()
              const passes = readPasses()
              const next = passes.shift()
              if (!next) throw new Error('Could not get a testnet relay pass. Try again.')
              writePasses(passes)
              return next
            })
            body = JSON.stringify({ ...payload, pass, ...(delivery ? { action: 'invoice', delivery } : {}) })
          } catch (error) {
            // The relay was never called, so a pending journal can safely retry.
            return new Response(JSON.stringify({
              ok: false, code: 'rejected',
              error: error instanceof Error ? error.message : 'Could not get a testnet relay pass. Try again.',
            }), { status: 400, headers: { 'Content-Type': 'application/json' } })
          }
        }
      } else {
        const token = await getRelayToken?.().catch(() => null)
        if (!token) return new Response(JSON.stringify({ ok: false, code: 'rejected', error: 'Verify your testnet wallet again.' }), { status: 401 })
        headers.set('Authorization', 'Bearer ' + token)
      }
    }
    return fetch(input, { ...init, headers, body, redirect: 'error', credentials: 'omit', cache: 'no-store',
      referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(45_000) })
  }) as typeof fetch })
  const relayOptions = relayOptionsFor()
  const relayReady = async () => {
    const state = (await relayStatus(relayOptions)).find(item => item.chainId === chain.id)
    if (symbol === 'USDC' && (!state || (state as { asset?: string }).asset !== symbol ||
      (state as { pool?: string }).pool?.toLowerCase() !== pool.toLowerCase())) {
      throw new Error('The USDC relay does not match this preview Vault. No funds moved.')
    }
    if (state?.lowBalance) throw new Error('The testnet relay needs a gas top-up. Try again later.')
    if (state?.gasHigh) throw new Error('Testnet gas is high right now. Try again shortly.')
    if (!state?.enabled || !state.relayer) throw new Error('The testnet relay is busy or unavailable. Try again shortly.')
    if (previewKey) await passLock(ensurePasses)
  }
  const ensureWallet = async () => {
    if (!wallet) throw new Error('Connect your original Elysium Testnet wallet for this action.')
    const [current] = await wallet.getAddresses()
    if (current?.toLowerCase() !== account.toLowerCase() || await wallet.getChainId() !== chain.id) {
      throw new Error('Select this wallet account on Elysium Testnet, then reconnect.')
    }
  }
  async function authorizePrivate() {
    if (wallet) await ensureWallet()
    else if (!config.hosted || !await getRelayToken?.()) throw new Error('Your verified Vault session has ended.')
  }
  const relay = async (intent: GloamIntent, delivery?: string): Promise<Hex> => {
    if (intent.chainId !== chain.id || intent.exec?.poolAddress.toLowerCase() !== pool.toLowerCase()) throw new Error('Invalid test vault target.')
    const hash = await relayIntent(intent, delivery ? relayOptionsFor(delivery) : relayOptions)
    if (!hashOk(hash)) throw new Error('The relay did not return a valid transaction hash.')
    return hash
  }
  const id = localVaultId(chain.id, pool, account)
  const storage = vaultJournal(id)
  const tree = sweepChainFromClient(api, { pool, fromBlock: config.block, chunkSize: BigInt(ELYSIUM_LOG_RANGE_DEFAULT) })
  const check = async () => {
    const [id, code, latest] = await Promise.all([api.getChainId(), api.getCode({ address: pool }), api.getBlockNumber()])
    if (id !== chain.id || !code || code === '0x' || keccak256(code).toLowerCase() !== config.codeHash.toLowerCase() || config.block > latest) {
      throw new Error('The configured test vault could not be verified. No funds moved.')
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
    const created: VaultJournal = { version: 1, notes: [], receive: await generateReceiveKey(), operation: null, outbox: [] }
    await storage.save(created)
    return created
  }
  const state = (fn: 'isSpent' | 'commitmentSeen', value: Hex, blockNumber?: bigint) =>
    api.readContract({ address: pool, abi: POOL_STATE_ABI, functionName: fn, args: [value], blockNumber })
  const receipt = (hash: Hex) => api.waitForTransactionReceipt({ hash, confirmations: 2, timeout: 36_000 })
  function rememberPayment(j: VaultJournal, operation: NonNullable<VaultJournal['operation']>, hash?: Hex) {
    if (hash && (operation.kind === 'pay' || operation.kind === 'receive')) {
      const localNote = operation.kind === 'receive' ? j.notes.find(note => note.commitment === operation.target) : undefined
      const amount = operation.amount ?? localNote?.amountWei
      if (amount) j.activity = addPaymentActivity(j.activity, {
        id: hash, direction: operation.kind === 'pay' ? 'sent' : 'received',
        kind: operation.paymentKind ?? (operation.invoiceId ? 'invoice' : 'payment'),
        amount: fmt(BigInt(amount)), ...(symbol === 'USDC' ? { asset: symbol } : {}), at: Date.now(),
      })
    }
    if (operation.ticket && hash && !j.outbox.some(entry => entry.hash === hash)) {
      j.outbox.unshift({ ticket: operation.ticket, hash, invoiceId: operation.invoiceId })
    }
    if (operation.invoiceId) {
      j.paidInvoices ??= []
      if (!j.paidInvoices.includes(operation.invoiceId)) j.paidInvoices.unshift(operation.invoiceId)
    }
  }
  async function reconcile(j: VaultJournal) {
    const p = j.operation
    if (!p) return
    const tx = p.hash ? await api.getTransactionReceipt({ hash: p.hash }).catch(() => null) : null
    if (!tx || (await api.getBlockNumber()) < tx.blockNumber + 1n) return
    if (tx.status === 'reverted') { j.operation = null; await storage.save(j); return }
    if (!await checkOutcome(p, tx)) return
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
            event.args.from.toLowerCase() === account.toLowerCase() && event.args.amount.toString() === p.amount
        }
      } catch { return false }
      return false
    })
  }
  async function liveNotes(j: VaultJournal) {
    const blockNumber = await api.getBlockNumber({ cacheTime: 0 })
    const notes = await Promise.all(j.notes.filter(n => n.asset.toLowerCase() === asset && BigInt(n.amountWei) > 0n).map(async note => {
      const [seen, spent] = await Promise.all([state('commitmentSeen', note.commitment, blockNumber), state('isSpent', note.nullifier, blockNumber)])
      return seen && !spent ? note : null
    }))
    return notes.filter((n): n is NoteExport => n !== null)
  }

  const refresh = () => exclusive(async () => {
    if (!wallet) await authorizePrivate()
    await check()
    const j = await getJournal()
    await reconcile(j)
    const [notes, fee] = await Promise.all([liveNotes(j), cashOutFeeLive(api, pool, 10n ** BigInt(meta.decimals))])
    return {
      receiveTag: veyloraReceiveTag(j.receive.tag), balance: fmt(notes.reduce((total, n) => total + BigInt(n.amountWei), 0n)),
      notes: notes.map(n => ({ commitment: n.commitment, amount: fmt(BigInt(n.amountWei)) })),
      feeBps: fee.feeBps, pending: j.operation?.kind ?? null, outbox: j.outbox.map(entry => ({ ...entry, ticket: giveawayMode(entry.ticket) ? entry.ticket : veyloraPaymentCode(entry.ticket) })),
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
    async function relayWithJournal(intent: GloamIntent, delivery?: string) {
      try { await authorizePrivate(); }
      catch (error) { j.operation = null; await save(); throw error }
      try { return await relay(intent, delivery) }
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
      const result = await receipt(hash)
      if (result.status !== 'success') {
        j.operation = null
        await save()
        throw new Error('The testnet transaction reverted. No balance was credited.')
      }
      const op = j.operation
      if (!op || !await checkOutcome(op, result)) throw new Error('The transaction did not verify against this vault. No payment was credited.')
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
      throw new Error('This payment is not for the Veylora ' + symbol + ' test vault.')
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
    if (!previewKey || !config.hosted || window.location.protocol !== 'https:') return null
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
      const response = await fetch(testnetVaultApi('hype-inbox') + (isUsdcVaultPage() ? '&' : '?') + 'after=' + (j.deliveryCursor ?? 0), {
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
      const secured = await secureNote(j, clear, 'invoice')
      await remove(row.hash)
      return secured ? balanceEntry(secured) : null
    }
    return null
  })

  const run = (command: VaultCommand) => exclusive(async () => {
    await check()
    const j = await getJournal()
    await reconcile(j)
    if (j.operation) throw new Error('A transaction needs reconciling. Refresh before continuing; do not clear browser data.')
    if (!wallet && command.type !== 'receive' && !(command.type === 'pay' && command.invoice)) {
      throw new Error('Connect your original Elysium Testnet wallet for this action.')
    }
    await authorizePrivate()
    const { save, keep, relayWithJournal, finalize } = mutations(j)
    if (command.type === 'deposit') {
      if (!wallet) throw new Error('Connect your original Elysium Testnet wallet to deposit.')
      await relayReady() // Don't take deposits while the test vault has no working exit path.
      const amount = positiveAmount(command.amount)
      const cap = await readDepositLimit(api, pool, asset)
      if (!cap.on || !cap.perDeposit || amount > cap.perDeposit || amount > cap.room || amount > meta.maxInvoice) {
        throw new Error('That deposit exceeds the configured test Vault limit for ' + symbol + '.')
      }
      const value = symbol === 'HYPE' ? amount : 0n
      if (await api.getBalance({ address: account }) <= value) throw new Error('Your test wallet needs HYPE for network gas.')
      if (symbol === 'USDC' && await api.readContract({ address: asset, abi: erc20Abi, functionName: 'balanceOf', args: [account] }) < amount) {
        throw new Error('Your test wallet does not have enough test USDC.')
      }
      const intent = await buildShieldBoundIntent({ chainId: chain.id, poolAddress: pool, asset, amountWei: amount, client: api, prover: await getProver('shield') })
      const args = intent.exec.args as readonly [Address, bigint, Hex, Hex]
      await ensureWallet()
      if (symbol === 'USDC') {
        const allowance = () => api.readContract({ address: asset, abi: erc20Abi, functionName: 'allowance', args: [account, pool] })
        if (await allowance() < amount) {
          const approval = await api.simulateContract({ account, address: asset, abi: erc20Abi, functionName: 'approve', args: [pool, amount] })
          if (!approval.result) throw new Error('The test USDC contract rejected approval.')
          await ensureWallet()
          const approved = await receipt(await wallet.writeContract(approval.request))
          if (approved.status !== 'success' || await allowance() < amount) throw new Error('USDC allowance was not confirmed. No deposit was sent.')
        }
      }
      await api.simulateContract({ account, address: pool, abi: shieldBound, functionName: 'shieldBound', args, value })
      await ensureWallet()
      keep({ secret: intent.note.secret, nullifier: intent.note.nullifier, commitment: intent.note.commitment, amountWei: amount.toString(), asset })
      j.operation = { kind: 'deposit', target: intent.note.commitment, amount: amount.toString() }
      await save()
      let hash: Hex
      try {
        hash = await wallet.writeContract({ address: pool, abi: shieldBound, functionName: 'shieldBound', args, value })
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
      if (invoice && !previewKey) throw new Error('Private invoice delivery is temporarily unavailable. No payment was sent.')
      const tag = command.type === 'pay' ? sdkReceiveTag(command.recipient.trim()) : null
      if (command.type === 'pay' && (!tag || !isReceiveTag(tag))) throw new Error('Enter the recipient’s Veylora receive tag.')
      const notes = await liveNotes(j)
      const input = notes.filter(n => BigInt(n.amountWei) >= amount).sort((a, b) => BigInt(a.amountWei) < BigInt(b.amountWei) ? -1 : 1)[0]
      if (!input) throw new Error('No single confirmed deposit covers this payment. Make a smaller payment.')
      const path = await tree.pathForCommitment(input.commitment)
      if (!path) throw new Error('The pool has not indexed this balance yet. Try refreshing.')
      const intent = await buildPrivateSendIntent({ chainId: chain.id, poolAddress: pool, asset, path,
        secretHex: input.secret, amountInWei: BigInt(input.amountWei), amountPayWei: amount, prove: await getProver('transfer') })
      const notePackage = encodeNotePackage({ ...intent.paymentNote, pool, chainId: chain.id })
      const ticket = command.type === 'giveaway' ? await createGiveawayTicket(notePackage, command.lock)
        : await sealToReceiveTag(notePackage, tag!)
      await authorizePrivate()
      if (invoice) validateInvoice(invoice, pool, Date.now(), [symbol])
      keep(intent.changeNote)
      j.operation = { kind: 'pay', input: input.nullifier, target: intent.paymentNote.commitment, ticket: invoice ? undefined : ticket, invoiceId: invoice?.id,
        amount: amount.toString(), paymentKind: invoice ? 'invoice' : command.type === 'giveaway' ? 'giveaway' : 'payment' }
      await save()
      await finalize(await relayWithJournal(intent, invoice ? ticket : undefined))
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
    if (!isAddress(command.recipient)) throw new Error('Enter a valid Elysium testnet withdrawal address.')
    const note = (await liveNotes(j)).find(n => n.commitment === command.commitment)
    if (!note) throw new Error('Choose an available balance entry.')
    const path = await tree.pathForCommitment(note.commitment)
    if (!path) throw new Error('This entry has not been indexed yet.')
    const intent = await buildUnshieldIntent({ chainId: chain.id, poolAddress: pool, asset, path,
      secretHex: note.secret, amountWei: BigInt(note.amountWei), to: getAddress(command.recipient), prove: await getProver('unshield'), client: api })
    await ensureWallet()
    j.operation = { kind: 'withdraw', input: note.nullifier, amount: note.amountWei, recipient: getAddress(command.recipient) }
    await save()
    await finalize(await relayWithJournal(intent))
    return 'Public withdrawal confirmed.'
  })
  const reconcileHash = (value: string) => exclusive(async () => {
    if (!wallet) await authorizePrivate()
    if (!hashOk(value)) throw new Error('Enter a valid Elysium Testnet transaction hash.')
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
  return { refresh, run, reconcileHash, syncIncoming, sessionOnly: !wallet }
}

export type HypeVault = ReturnType<typeof createHypeVault>
export type HypeVaultSnapshot = Awaited<ReturnType<HypeVault['refresh']>>
