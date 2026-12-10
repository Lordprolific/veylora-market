// Local-only end-to-end test against a fresh fixture deployed with --local --usdc.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { artifactProver, buildShieldBoundIntent, buildPrivateSendIntent, buildUnshieldIntent, circuitArtifactFiles, decodeNotePackage, encodeNotePackage, generateReceiveKey, openSealedTicket, sealToReceiveTag, sweepChainFromClient } from '@gloamtrade/sdk'
import { createPublicClient, createWalletClient, defineChain, erc20Abi, http, parseAbi } from 'viem'
const cfg=JSON.parse(readFileSync(process.argv[2],'utf8'))
assert.equal(cfg.local,true)
assert.equal(cfg.symbol,'USDC')
assert.equal(cfg.chainId,99801)
const rpc='http://127.0.0.1:4778'
const chain=defineChain({id:99801,name:'Local USDC test',nativeCurrency:{name:'HYPE',symbol:'HYPE',decimals:18},rpcUrls:{default:{http:[rpc]}}})
const client=createPublicClient({chain,transport:http(rpc),pollingInterval:50})
const wallet=createWalletClient({chain,transport:http(rpc)})
assert.equal(await client.getChainId(),99801)
const [payer,recipient]=await wallet.getAddresses()
assert.ok(payer&&recipient&&payer!==recipient)
const token=cfg.asset
const pool=cfg.pool
const paths=sweepChainFromClient(client,{pool,fromBlock:BigInt(cfg.poolBlock),chunkSize:100n})
const contracts=parseAbi([
  'function shieldBound(address asset,uint256 amount,bytes32 commitment,bytes proof) payable',
  'function transfer(bytes proof,bytes32 root,bytes32 nullifier,bytes32[2] commitments)',
  'function unshield(bytes proof,bytes32 root,bytes32 nullifier,address asset,address to,uint256 amount)'
])
const prove=name=>{
  const files=circuitArtifactFiles(name,'production')
  const file=part=>resolve(process.env.GLOAM_SOURCE_DIR,'app/public/circuits',files[part])
  return artifactProver({wasm:file('wasm'),zkey:file('zkey')})
}
async function confirmed(hash){
  const receipt=await client.waitForTransactionReceipt({hash})
  assert.equal(receipt.status,'success')
}
const balance=address=>client.readContract({address:token,abi:erc20Abi,functionName:'balanceOf',args:[address]})
const payerBefore=await balance(payer)
const recipientBefore=await balance(recipient)
const deposit=250123n, send=123456n
await confirmed(await wallet.writeContract({account:payer,address:token,abi:erc20Abi,functionName:'approve',args:[pool,deposit]}))
const shield=await buildShieldBoundIntent({chainId:99801,poolAddress:pool,asset:token,amountWei:deposit,client,prove:prove('shield')})
assert.equal(shield.exec.valueWei,0n)
await confirmed(await wallet.writeContract({account:payer,address:pool,abi:contracts,functionName:'shieldBound',args:shield.exec.args,value:0n}))
assert.equal(await balance(payer),payerBefore-deposit)
assert.equal(await balance(pool),deposit)
const spendPath=await paths.pathForCommitment(shield.note.commitment)
assert.ok(spendPath)
const tx=await buildPrivateSendIntent({chainId:99801,poolAddress:pool,asset:token,path:spendPath,secretHex:shield.note.secret,amountInWei:deposit,amountPayWei:send,prove:prove('transfer')})
const receiver=await generateReceiveKey()
const ticket=await sealToReceiveTag(encodeNotePackage({...tx.paymentNote,chainId:99801,pool}),receiver.tag)
await confirmed(await wallet.writeContract({account:payer,address:pool,abi:contracts,functionName:'transfer',args:tx.exec.args}))
assert.equal(await balance(recipient),recipientBefore)
const note=decodeNotePackage(await openSealedTicket(ticket,receiver))
const notePath=await paths.pathForCommitment(note.commitment)
assert.ok(notePath)
assert.equal(note.asset.toLowerCase(),token.toLowerCase())
assert.equal(BigInt(note.amountWei),send)
const exit=await buildUnshieldIntent({chainId:99801,poolAddress:pool,asset:token,path:notePath,secretHex:note.secret,amountWei:send,to:recipient,client,prove:prove('unshield')})
await confirmed(await wallet.writeContract({account:recipient,address:pool,abi:contracts,functionName:'unshield',args:exit.exec.args}))
assert.equal(await balance(recipient),recipientBefore+send)
assert.equal(await balance(pool),deposit-send)
console.log('PASS: approve → deposit 0.250123 → private send and decrypt 0.123456 → withdraw 0.123456 USDC; balances exact.')

// snarkjs may leave proving workers active after successful assertions.
process.exit(0)
