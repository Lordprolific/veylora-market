import { createPublicClient, createWalletClient, custom, defineChain, erc20Abi, isAddress, keccak256, parseAbi, zeroAddress, type Address, type EIP1193Provider, type Hex } from 'viem'
import { HYPE_RPC, ELYSIUM_MAINNET_CHAIN_ID } from './hype-vault-config'
import { publicRpc } from './public-rpc'
import { canonicalName, feeCents, leaseStatus } from './username-pricing'
import { readMarketWallet, type Provider } from './elysium-market-auth'
import { veyloraReceiveTag } from './hype-vault-tags'
import { vaultPaymentAssets, type VaultPaymentAsset } from './vault-payment-assets'

const address: Address = import.meta.env.VITE_USERNAME_REGISTRY || zeroAddress
const pinned = import.meta.env.VITE_USERNAME_CODE_HASH
export const namesLive = isAddress(address) && address !== zeroAddress && /^0x[a-f0-9]{64}$/.test(pinned)
const chain = defineChain({id: ELYSIUM_MAINNET_CHAIN_ID, name: 'Elysium', nativeCurrency: {name:'HYPE', symbol:'HYPE', decimals:18}, rpcUrls:{default:{http:[HYPE_RPC]}}})
const client = createPublicClient({cacheTime:0,chain, transport:publicRpc(HYPE_RPC)})
const token = vaultPaymentAssets.VEYLORA.address
const abi = parseAbi([
  'function leases(string) view returns (address,uint256,uint256)',
  'function cents(string,uint8) pure returns (uint256)',
  'function quote(string,uint8) view returns (uint256)',
  'function resolve(string,address) view returns (address,string)',
  'function purchase(string,uint8,uint256,uint256,uint256,address,string)',
  'function link(string,address,string)',
])
const registry = {address, abi}
async function verify() {
  if (!namesLive || await client.getChainId() !== chain.id) throw Error('Registration is unavailable.')
  const code = await client.getCode({address})
  if (!code || keccak256(code) !== pinned) throw Error('Registry verification failed.')
}

export async function resolveUsername(input:string, asset:VaultPaymentAsset) {
  const name = canonicalName(input)
  if (!name) throw Error('Invalid username.')
  await verify()
  const [owner, tag] = await client.readContract({...registry,functionName:'resolve',args:[name,vaultPaymentAssets[asset].address]})
    .catch(() => { throw Error('Could not verify an active @' + name + ' receive tag for ' + asset + '.') })
  return {name, owner, tag:veyloraReceiveTag(tag)}
}

export async function lookupName(name:string, account:string|null) {
  if (!name || canonicalName(name) !== name) throw Error('Invalid username.')
  await verify()
  const block = await client.getBlock()
  const [owner, expiry] = await client.readContract({...registry, blockNumber:block.number, functionName:'leases', args:[name]})
  return {block, expiry, state:leaseStatus(owner,expiry,block.timestamp,account)}
}

export class NameTaken extends Error {}

export async function reviewName(name:string, months:number, account:Address) {
  const {block, expiry, state} = await lookupName(name,account)
  if (state === 'taken') throw new NameTaken()
  const renewal = state === 'owned'
  const base = {...registry, blockNumber:block.number}
  const args = [name,months] as const
  const cents = await client.readContract({...base,functionName:'cents',args})
  if (cents !== BigInt(feeCents(name,months))) throw Error('Pricing changed.')
  const cost = await client.readContract({...base,functionName:'quote',args})
  return {name,months,account,expiry,renewal,cost,deadline:block.timestamp+300n}
}
export type NameReview = Awaited<ReturnType<typeof reviewName>>

export async function registerName(provider:Provider, review:NameReview, asset:VaultPaymentAsset, receive:string, linkOnly:boolean) {
  const {account,name,months,expiry,cost,deadline} = review
  const wallet = createWalletClient({account,chain,transport:custom(provider as EIP1193Provider,{retryCount:0})})
  const check = async () => {
    const current = await lookupName(name,account)
    if (current.state === 'taken') throw new NameTaken()
    if (current.expiry !== expiry || (current.state === 'owned') !== review.renewal) throw Error('Lease changed.')
    if (await readMarketWallet(provider) !== account.toLowerCase()) throw Error('Wallet changed.')
    if (current.block.timestamp > deadline) throw Error('Review a new quote.')
  }
  const confirm = async (hash:Hex) => {
    const receipt = await client.waitForTransactionReceipt({hash, confirmations:2, timeout:120000})
    if (receipt.status !== 'success' || receipt.transactionHash !== hash) throw Error('Unconfirmed transaction.')
  }
  await check()
  const target = [vaultPaymentAssets[asset].address,veyloraReceiveTag(receive)] as const
  if (linkOnly) {
    const {request} = await client.simulateContract({...registry,account,functionName:'link',args:[name,...target]})
    return confirm(await wallet.writeContract(request))
  }
  const allowance = await client.readContract({abi:erc20Abi,address:token,functionName:'allowance',args:[account,address]})
  if (allowance < cost) {
    const {request} = await client.simulateContract({account,abi:erc20Abi,address:token,functionName:'approve',args:[address,cost]})
    await confirm(await wallet.writeContract(request))
  }
  await check()
  const {request} = await client.simulateContract({...registry,account,functionName:'purchase',args:[name,months,expiry,cost,deadline,...target]})
  await confirm(await wallet.writeContract(request))
}
