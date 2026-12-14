import { createPublicClient, defineChain, http, keccak256, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

type Request = { method?: string }
type Response = { setHeader: (k: string, v: string) => void; status: (n: number) => { json: (data: unknown) => unknown } }
const chain = defineChain({
  id:99901, name:'Elysium',
  nativeCurrency:{name:'HYPE',symbol:'HYPE',decimals:18},
  rpcUrls:{default:{http:['https://rpc.elysium.kinetiq.xyz']}},
})
const branch = 'preview/elysium-mainnet-review-dec13'
const pool = '0x10c4b04c78c9d4713877f36f0ded13ac61f487e1' as const

/** Staging status only. No signer can be reached from an HTTP POST. */
export default async function handler(req:Request,res:Response) {
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Robots-Tag','noindex, nofollow')
  if (process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!==branch) {
    return res.status(404).json({error:'Not found.'})
  }
  if(req.method!=='GET') return res.status(405).json({error:'Mainnet relay submission is disabled.'})
  const key=process.env.MAINNET_PREVIEW_RELAY_SIGNER_KEY??''
  const expected=process.env.MAINNET_PREVIEW_RELAY_EXPECTED_ADDRESS??''
  const hash=process.env.MAINNET_PREVIEW_PQ_POOL_CODE_HASH??''
  if(!/^0x[0-9a-f]{64}$/i.test(key)||!/^0x[0-9a-f]{40}$/i.test(expected)||!/^0x[0-9a-f]{64}$/i.test(hash)) {
    return res.status(503).json({chainId:99901,signerVerified:false,submissionsEnabled:false})
  }
  try {
    if(privateKeyToAccount(key as Hex).address.toLowerCase()!==expected.toLowerCase()) throw Error()
    const client=createPublicClient({chain,transport:http(undefined,{timeout:6500,retryCount:0})})
    const actual=await client.getChainId()
    if(actual!==chain.id) throw Error()
    const block=await client.getBlockNumber()
    const [code,balance]=await Promise.all([client.getCode({address:pool,blockNumber:block}),client.getBalance({address:expected as Address,blockNumber:block})])
    if(!code||code==='0x'||keccak256(code).toLowerCase()!==hash.toLowerCase()) throw Error()
    return res.status(200).json({chainId:actual,block:block.toString(),upstreamPoolVerified:true,signerVerified:true,
      signerBinding:keccak256(expected.toLowerCase() as Hex),funded:balance>0n,submissionsEnabled:false})
  } catch {
    return res.status(503).json({chainId:99901,signerVerified:false,submissionsEnabled:false})
  }
}
