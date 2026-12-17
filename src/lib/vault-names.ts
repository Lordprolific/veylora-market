import { createPublicClient, createWalletClient, custom, defineChain, encodeAbiParameters, erc20Abi,
  formatUnits, keccak256, parseAbi, parseAbiParameters, stringToHex, toHex, zeroAddress,
  type Address, type EIP1193Provider, type Hex } from 'viem'
import { publicRpc } from './public-rpc.ts'
import { sdkReceiveTag, VEYLORA_RECEIVE_PREFIX } from './hype-vault-tags.ts'
import type { VaultPaymentAsset } from './vault-payment-assets.ts'

export type Deployment = { registry: Address; runtime: Hex; currency: Address; treasury: Address; unit: bigint; decimals: number; symbol: string }
// Only enable after verifying deployed bytecode, currency and collection address.
export const nameDeployment: Deployment | undefined = undefined
const chain = defineChain({ id: 99901, name: 'Elysium Mainnet', nativeCurrency: { name:'HYPE',symbol:'HYPE',decimals:18 },
  rpcUrls:{default:{http:['https://rpc.elysium.kinetiq.xyz']}} })
const abi = parseAbi([
  'function lookup(string,bool) view returns (address,uint64,uint64,string)',
  'function price(string,uint8) view returns (uint256)',
  'function token() view returns (address)',
  'function treasury() view returns (address)',
  'function unit() view returns (uint256)',
  'function commit(bytes32)',
  'function register(string,uint8,bool,string,bytes32)',
  'function renew(string,uint8,uint64)',
  'function link(string,bool,string,uint64)',
])
export function handle(raw:string) {
  const name = raw.trim().replace(/^@/,'')
  if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) throw Error('Use 3–20 letters A–Z, digits or underscores.')
  if (/^(veylora|veyloramarket|admin|support|official)$/i.test(name)) throw Error('This username is reserved.')
  return name.toLowerCase()
}
export function leasePrice(raw:string, months:number, unit:bigint) {
  const n = handle(raw).length
  if (![6,12,24].includes(months) || unit <= 0n) throw Error('Invalid lease terms.')
  return (unit * (n===3?50n:n===4?15n:5n) * BigInt(months) * 10025n + 119999n) / 120000n
}
export function fingerprint(tag:string) {
  return keccak256(stringToHex(tag)).slice(2,26).match(/.{4}/g)!.join(' ')
}
export type Destination = { name:string; asset:VaultPaymentAsset; tag:string; holder:Address; version:bigint; expiry:bigint }
export function assertDestination(old:Destination, next:Destination) {
  if (old.name!==next.name || old.asset!==next.asset || old.holder!==next.holder || old.version!==next.version || old.tag!==next.tag)
    throw Error('Recipient changed. Verify their fingerprint again.')
}

export function nameClient(account:Address, provider:EIP1193Provider|undefined, asset:VaultPaymentAsset,
  ensureWallet:()=>Promise<void>, deployment=nameDeployment, transport=publicRpc(chain.rpcUrls.default.http[0],20000)) {
  if (!deployment || !provider) return null
  const {registry:address, treasury, currency, decimals, symbol, runtime, unit} = deployment
  const api = createPublicClient({chain,transport, pollingInterval:1250})
  const wallet = createWalletClient({chain,account, transport:custom(provider,{retryCount:0})})
  const contract = {address,abi}
  const usdc = asset==='USDC'
  async function lookup(raw:string) {
    const name = handle(raw)
    const [chainId, block, code] = await Promise.all([api.getChainId(),api.getBlock({blockTag:'latest'}),api.getCode({address})])
    const skew = Math.abs(Date.now()/1000-Number(block.timestamp))
    if (chainId!==chain.id || !code || keccak256(code)!==runtime || skew>120) throw Error('Cannot verify the username registry or block time.')
    const [holder,expiry,version,tag] = await api.readContract({...contract,functionName:'lookup',args:[name,usdc],blockNumber:block.number})
    return {name,holder,expiry,version,tag,asset,now:block.timestamp}
  }
  async function resolve(raw:string):Promise<Destination> {
    const record = await lookup(raw)
    if (record.expiry<=record.now+300n) throw Error('Username unavailable or expiring soon.')
    if (!record.tag.startsWith(VEYLORA_RECEIVE_PREFIX) || !sdkReceiveTag(record.tag)) throw Error('No valid '+asset+' Vault linked to this username.')
    return record
  }
  async function quote(raw:string, months:number, tag:string, link=false) {
    if (!sdkReceiveTag(tag) || !tag.startsWith(VEYLORA_RECEIVE_PREFIX)) throw Error('Invalid receive tag.')
    const r = await lookup(raw)
    const free = r.holder===zeroAddress || r.now >= r.expiry+2592000n
    if (!free && r.holder.toLowerCase()!==account.toLowerCase()) throw Error('That username is taken.')
    if (link && (free || r.expiry<=r.now || tag===r.tag)) throw Error('Only active names with a different receive tag can be linked.')
    const action = link ? 'Link' : free ? 'Register' : 'Renew'
    const fee = link ? 0n : leasePrice(r.name,months,unit)
    const [token,recipient,rate,price,precision] = await Promise.all([
      api.readContract({...contract,functionName:'token'}),api.readContract({...contract,functionName:'treasury'}),
      api.readContract({...contract,functionName:'unit'}),api.readContract({...contract,functionName:'price',args:[r.name,months]}),
      api.readContract({address:currency,abi:erc20Abi,functionName:'decimals'})])
    if (token.toLowerCase()!==currency.toLowerCase() || recipient.toLowerCase()!==treasury.toLowerCase() ||
        rate!==unit || price!==leasePrice(r.name,months,unit) || precision!==decimals) throw Error('Username fee configuration mismatch.')
    return {...r,action,months,fee,display:formatUnits(fee,decimals)+' '+symbol,localTag:tag}
  }
  async function checkout(q:Awaited<ReturnType<typeof quote>>, status:(message:string)=>void) {
    const {name,months,fee,localTag,action}=q
    const check=async()=>{
      await ensureWallet()
      const next=await quote(name,months,localTag,action==='Link')
      if (next.action!==action || next.version!==q.version || next.expiry!==q.expiry || next.fee!==fee || next.asset!==q.asset)
        throw Error('Registration changed. Check the username again.')
    }
    async function confirm(hash:Hex) {
      status('Confirming '+hash)
      const receipt=await api.waitForTransactionReceipt({hash,confirmations:2,timeout:120000})
      if (receipt.status!=='success' || receipt.transactionHash!==hash) throw Error('Check wallet activity before retrying.')
      return receipt
    }
    await check()
    const args=[name,months,usdc,localTag,toHex(crypto.getRandomValues(new Uint8Array(32)))] as const
    if (fee) {
      const token={address:currency,abi:erc20Abi}
      const balance=await api.readContract({...token,functionName:'balanceOf',args:[account]})
      if (balance<fee) throw Error('Insufficient '+symbol+' for registration.')
      const allowance=await api.readContract({...token,functionName:'allowance',args:[account,address]})
      if (allowance<fee) {
        status('Approve exactly '+q.display+' in your wallet.')
        const sim=await api.simulateContract({...token,functionName:'approve',args:[address,fee],account})
        if (!sim.result) throw Error('Token approval failed.')
        await ensureWallet()
        await confirm(await wallet.writeContract(sim.request))
      }
    }
    if (action==='Register') {
      const digest=keccak256(encodeAbiParameters(parseAbiParameters('string,uint8,bool,string,bytes32,address'),[...args,account]))
      await check()
      status('Confirm the hidden registration commitment.')
      const sim=await api.simulateContract({...contract,account,functionName:'commit',args:[digest]})
      const receipt=await confirm(await wallet.writeContract(sim.request))
      const start=(await api.getBlock({blockNumber:receipt.blockNumber})).timestamp
      status('Waiting for the registration window. Keep this page open.')
      for (let i=0;(await api.getBlock()).timestamp<start+10n;i++) {
        if (i>=35) throw Error('Registration window delayed. Check the name again.')
        await new Promise(done=>setTimeout(done,1200))
      }
    }
    await check()
    status('Confirm '+action.toLowerCase()+' in your wallet.')
    if (action==='Register') {
      const sim=await api.simulateContract({...contract,account,functionName:'register',args})
      await confirm(await wallet.writeContract(sim.request))
    } else if (action==='Renew') {
      const sim=await api.simulateContract({...contract,account,functionName:'renew',args:[name,months,q.expiry]})
      await confirm(await wallet.writeContract(sim.request))
    } else {
      const sim=await api.simulateContract({...contract,account,functionName:'link',args:[name,usdc,localTag,q.version]})
      await confirm(await wallet.writeContract(sim.request))
    }
    const final=await lookup(name)
    if (final.holder.toLowerCase()!==account.toLowerCase() || (action==='Renew'?final.expiry<=q.expiry:final.tag!==localTag))
      throw Error('Check the confirmed transaction and current registration before retrying.')
    return final
  }
  return {resolve,quote,checkout}
}
export type NameClient = NonNullable<ReturnType<typeof nameClient>>
