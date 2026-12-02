import { CloakPrivate, elysiumTestnet, loadProver, MAIN_KEY, readMemo, relayerSubmitter, type Prover } from '@cloakely/sdk'
import { createWalletClient, custom, formatEther, toHex, type Address, type Hex } from 'viem'
import { browserWallet, selectElysium } from './elysium'
import { cloak, hypeWei, paymentClient, paymentCommitment, paymentReceipt } from './private-hype'

let prover: Promise<Prover> | undefined

export async function cloakWallet(expectedAccount: string) {
  const provider = browserWallet()
  await selectElysium(provider)
  const accounts = await provider.request({ method: 'eth_requestAccounts' })
  if (!Array.isArray(accounts) || accounts[0]?.toLowerCase() !== expectedAccount.toLowerCase()) {
    throw new Error('Select the wallet verified for this Veylora session.')
  }
  const wallet = createWalletClient({ account: accounts[0] as Address, chain: elysiumTestnet, transport: custom(provider) })
  const keys = await CloakPrivate.keysFromWallet(wallet, { chainId: elysiumTestnet.id, verify: true })
  const client = paymentClient()
  const account = new CloakPrivate(
    client, cloak.router, keys,
    () => prover ??= loadProver().catch(error => { prover = undefined; throw error }),
    relayerSubmitter(import.meta.env.VITE_CLOAK_RELAYER_URL || cloak.relayerUrl),
    cloak.vaultsBlock,
  )
  account.addAsset({ token: cloak.whype, pool: cloak.hypePool, symbol: 'HYPE', decimals: 18, fromBlock: cloak.vaultsBlock! })

  return {
    address: () => account.address(),
    async shield(amount: string) {
      return account.shieldHype(wallet, hypeWei(amount))
    },
    async send(recipient: string, amount: string, onStatus: (message: string) => void) {
      return account.send(cloak.whype, recipient, hypeWei(amount), onStatus)
    },
    async reveal(recipient: string, amount: string, hash: Hex, closesAt: string) {
      if ((await account.address()).toLowerCase() !== recipient.toLowerCase()) {
        throw new Error('This wallet does not own the winning Cloak address.')
      }
      const { outputs } = await paymentReceipt(client, hash, closesAt)
      for (const { args } of outputs) {
        const note = readMemo(keys.encPriv, args.encryptedOutput)
        if (!note || note.keyIndex !== MAIN_KEY || note.amount !== hypeWei(amount)) continue
        const opening = toHex(note.blinding, { size: 32 })
        if (await paymentCommitment(recipient, amount, opening) === args.commitment) return opening
      }
      throw new Error(`This transfer did not deliver the expected ${formatEther(hypeWei(amount))} HYPE note.`)
    },
  }
}
