import { execFileSync } from 'node:child_process'
import { closeSync, existsSync, fsyncSync, openSync, readdirSync, readFileSync, writeSync } from 'node:fs'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import solc from 'solc'
import { circuitArtifactFiles } from '@gloamtrade/sdk'
import { createPublicClient, createWalletClient, defineChain, encodeDeployData, encodeFunctionData, erc20Abi, formatEther, getAddress, http, isAddress, keccak256, parseEther, parseGwei, zeroAddress } from 'viem'
import { vaultPaymentAssets } from '../src/lib/vault-payment-assets.ts'
import { privateKeyToAccount } from 'viem/accounts'

const EXPECTED_SOURCE = '0879ef37d9f85c80cab2d36589367eb8afeb7e9e'
const id = 99801
const symbol=process.argv.includes('--usdc')?'USDC':'HYPE'
const capsForAsset=symbol==='USDC'?[1_000_000n,25_000_000n]:[parseEther('0.1'),parseEther('10')]
const local = process.argv.includes('--local')
const live = process.argv.includes('--broadcast-testnet')
if (local === live) throw new Error('Choose exactly one of --local or --broadcast-testnet.')
if (!process.env.GLOAM_SOURCE_DIR) throw new Error('GLOAM_SOURCE_DIR must point to the pinned Gloam checkout.')
const source = resolve(process.env.GLOAM_SOURCE_DIR)
if (execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], {encoding:'utf8'}).trim() !== EXPECTED_SOURCE ||
  execFileSync('git', ['-C', source, 'status', '--porcelain', '--', 'contracts/src', 'app/public/circuits'], {encoding:'utf8'}).trim()) {
  throw new Error('Unexpected Gloam revision or modified source.')
}
for (const circuit of ['shield','transfer','unshield']) {
  const files=circuitArtifactFiles(circuit,'production')
  for (const file of ['wasm','zkey']) {
    const digest=createHash('sha256').update(readFileSync(resolve(source,'app/public/circuits',files[file]))).digest('hex')
    if (digest!==files.sha256[file]) throw new Error(`Checksum mismatch: ${files[file]}`)
  }
}

const rpc=local?'http://127.0.0.1:4778':(process.env.HYPE_TESTNET_RPC_URL || 'https://testnet-rpc.elysium.kinetiq.xyz')
const endpoint=new URL(rpc)
if(live&&(endpoint.protocol!=='https:'||endpoint.username||endpoint.password))throw new Error('Use a trusted HTTPS testnet RPC.')
const chain=defineChain({id,name:'Elysium Testnet',testnet:true,nativeCurrency:{name:'Test HYPE',symbol:'HYPE',decimals:18},rpcUrls:{default:{http:[rpc]}}})
const transport=http(rpc,{timeout:22_000,retryCount:0})
const pub=createPublicClient({chain,transport,pollingInterval:local?50:1_250})
if(await pub.getChainId()!==id) throw new Error('For safety, this deployment requires chain 99801.')
const key=process.env.HYPE_TESTNET_DEPLOYER_KEY
if(live&&!/^0x[\da-f]{64}$/i.test(key??'')) throw new Error('A disposable testnet-only signer is required.')
if(live&&symbol==='USDC'){
  const address=vaultPaymentAssets.USDC.address
  const [name,decimals]=await Promise.all(['symbol','decimals'].map(functionName=>pub.readContract({address,abi:erc20Abi,functionName})))
  if(name!=='USDC'||decimals!==6)throw new Error('Canonical Elysium test USDC could not be verified.')
}
const account=local?(await createWalletClient({chain,transport}).getAddresses())[0]:privateKeyToAccount(key)
const deployer=typeof account==='string'?account:account.address
if (!deployer) throw new Error('No test deployer found.')
if(live&&deployer.toLowerCase()!==process.env.HYPE_EXPECTED_TESTNET_DEPLOYER?.toLowerCase())throw new Error('Configured signer must match the expected test deployer.')
const proposed=process.env.HYPE_GUARD_CONTROLLER ?? deployer
if(!isAddress(proposed)||proposed===zeroAddress) throw new Error('Invalid guard controller address.')
const controller=getAddress(proposed)
if (await pub.getBalance({address:deployer}) < (local?0n:parseEther('0.02'))) throw new Error('The testnet deployer needs at least 0.02 test HYPE for the guarded deployment.')
const signer=createWalletClient({account,chain,transport})
const poseidonContract=createRequire(import.meta.resolve('@gloamtrade/sdk'))('circomlibjs').poseidonContract
const sources={}
function collect(dir) {
  for(const file of readdirSync(resolve(source,'contracts',dir),{withFileTypes:true})){
    const name=dir+'/'+file.name
    if(file.isDirectory())collect(name)
    else if(name.endsWith('.sol'))sources[name]={content:readFileSync(resolve(source,'contracts',name),'utf8')}
  }
}
collect('src')
if(local&&symbol==='USDC') sources['UsdcRehearsal.sol']={content:`
pragma solidity ^0.8.20;
contract UsdcRehearsal {
  uint8 constant public decimals=6;
  string constant public symbol="USDC";
  mapping(address=>uint256) public balanceOf;
  mapping(address=>mapping(address=>uint256)) public allowance;
  constructor(){balanceOf[msg.sender]=10_000_000;}
  function approve(address to,uint256 n) external returns(bool){allowance[msg.sender][to]=n;return true;}
  function transfer(address to,uint256 n) external returns(bool){balanceOf[msg.sender]-=n;balanceOf[to]+=n;return true;}
  function transferFrom(address from,address to,uint256 n) external returns(bool){
    allowance[from][msg.sender]-=n;balanceOf[from]-=n;balanceOf[to]+=n;return true;
  }
}`}

const output=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources,settings:{optimizer:{enabled:true,runs:200},evmVersion:'shanghai',outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}}})))
if(output.errors?.some(e=>e.severity==='error'))throw new Error('Pinned Gloam contracts did not compile.')
const contracts=Object.assign({},...Object.values(output.contracts))
const transactions={}
let gasPaid=0n
const journal=process.env.HYPE_DEPLOY_JOURNAL
const fundingFloor=parseEther('0.023')
const maxDeploySpend=parseEther('0.015')
const maxGasPrice=parseGwei('0.5')
const prior=new Map()
let journalFd
let sequence=0
let startNonce
const save=(row)=>{
  writeSync(journalFd,JSON.stringify(row)+'\n')
  fsyncSync(journalFd)
}
if(live){
  if(!journal)throw new Error('Set HYPE_DEPLOY_JOURNAL to a durable, non-source-controlled path.')
  const exists=existsSync(journal)
  if(exists){
    const [header,...rows]=readFileSync(journal,'utf8').trim().split('\n').map(line=>JSON.parse(line))
    if(header.chainId!==id||header.source!==EXPECTED_SOURCE||header.deployer!==deployer||header.controller!==controller||(header.asset??'HYPE')!==symbol||
      !Number.isSafeInteger(header.startNonce)||header.startNonce<0)throw new Error('Deployment journal belongs to a different run.')
    startNonce=header.startNonce
    for(const row of rows)if(row.phase==='prepared'){
      if(prior.has(row.label)||row.nonce!==startNonce+prior.size)throw new Error('Deployment journal sequence is invalid.')
      prior.set(row.label,row)
    }
    journalFd=openSync(journal,'a')
  } else {
    const [pending,confirmed]=await Promise.all(['pending','latest'].map(blockTag=>pub.getTransactionCount({address:deployer,blockTag})))
    if(pending!==confirmed||confirmed!==0)throw new Error('Fresh run requires the unused deployer; recover from the prior deployment journal instead.')
    startNonce=confirmed
    journalFd=openSync(journal,'ax',0o600)
    save({phase:'start',chainId:id,source:EXPECTED_SOURCE,deployer,controller,startNonce,asset:symbol})
  }
}
async function sendSigned(label,{data,to}){
  const nonce=startNonce+sequence++
  const priorStep=prior.get(label)
  const dataHash=keccak256(data)
  if(priorStep){
    if(priorStep.nonce!==nonce||priorStep.to!==to||priorStep.dataHash!==dataHash)throw new Error('Deployment differs from journal. Stop before retrying.')
    const receipt=await pub.getTransactionReceipt({hash:priorStep.hash}).catch(()=>null)
    if(!receipt)throw new Error(`No matching receipt for ${label} (${priorStep.hash}). Reconcile before any retry.`)
    return priorStep.hash
  }
  const [pending,confirmed,quote,block,balance]=await Promise.all([
    pub.getTransactionCount({address:deployer,blockTag:'pending'}),
    pub.getTransactionCount({address:deployer,blockTag:'latest'}),
    pub.getGasPrice(),
    pub.getBlock({blockTag:'latest'}),
    pub.getBalance({address:deployer,blockTag:'pending'}),
  ])
  if(pending!==nonce||confirmed!==nonce)throw new Error('Signer nonce changed unexpectedly. Stop and reconcile.')
  const fee=(block.baseFeePerGas??0n)>quote?block.baseFeePerGas:quote
  const price=fee+fee/5n
  if(price===0n||price>maxGasPrice)throw new Error('Gas price exceeds the test deployment cap.')
  const est=await pub.estimateGas({account:deployer,to,data,gasPrice:price})
  const gas=est+est/5n
  if(gasPaid+gas*price>maxDeploySpend||balance<fundingFloor+gas*price)throw new Error('Test deployment fee or reserves exceed budget.')
  const serializedTransaction=await account.signTransaction({chainId:id,type:'legacy',nonce,gas,gasPrice:price,to,data,value:0n})
  const hash=keccak256(serializedTransaction)
  save({phase:'prepared',label,nonce,hash,to,dataHash,gas:String(gas),gasPrice:String(price)})
  console.error(`Prepared ${label}: ${hash}`)
  let accepted
  try { accepted=await pub.sendRawTransaction({serializedTransaction}) }
  catch { throw new Error(`Submission uncertain for ${label} (${hash}). Reconcile before any retry.`) }
  if(accepted.toLowerCase()!==hash)throw new Error('RPC returned a different hash. Stop and reconcile.')
  return hash
}
async function confirm(label,hash){
  transactions[label]=hash
  const receipt=await pub.waitForTransactionReceipt({hash,confirmations:local?1:2,timeout:90_000})
  if(receipt.status!=='success')throw new Error(`Deployment step failed: ${label}. Hash ${hash}`)
  if(receipt.from.toLowerCase()!==deployer.toLowerCase())throw new Error('Unexpected deployment receipt sender.')
  gasPaid+=receipt.gasUsed*receipt.effectiveGasPrice
  if(live)save({phase:'confirmed',label,hash,block:String(receipt.blockNumber),contract:receipt.contractAddress,fee:String(receipt.gasUsed*receipt.effectiveGasPrice)})
  console.error(`${label}: ${hash}`)
  return receipt
}
async function deploy(label,abi,bytecode,args=[]){
  const hash=live?await sendSigned(label,{data:encodeDeployData({abi,bytecode,args})}):await signer.deployContract({abi,bytecode,args})
  const receipt=await confirm(label,hash)
  if(!receipt.contractAddress)throw new Error(`Missing deployed address: ${label}`)
  return {address:receipt.contractAddress,block:receipt.blockNumber,abi}
}
async function named(name,args=[]){const c=contracts[name];return deploy(name,c.abi,'0x'+c.evm.bytecode.object,args)}
async function write(c,name,args=[]){
  if(live)return confirm(name,await sendSigned(name,{to:c.address,data:encodeFunctionData({abi:c.abi,functionName:name,args})}))
  const {request}=await pub.simulateContract({address:c.address,abi:c.abi,account:deployer,functionName:name,args})
  return confirm(name,await signer.writeContract({...request,account}))
}
const asset=symbol==='HYPE'?zeroAddress:local?(await named('UsdcRehearsal')).address:vaultPaymentAssets.USDC.address
const poseidon=await deploy('PoseidonT3',poseidonContract.generateABI(2),poseidonContract.createCode(2))
const shield=await named('ShieldVerifierFinal')
const transfer=await named('TransferVerifierFinal')
const unshield=await named('UnshieldVerifierFinal')
const shieldI=await named('ShieldIVerifierFinal',[shield.address])
const transferI=await named('TransferIVerifierFinal',[transfer.address])
const unshieldI=await named('UnshieldIVerifierFinal',[unshield.address])
const dual=await named('DualProofVerifier',[unshieldI.address,transferI.address])
const vault=await named('ShieldPoolPayments',[poseidon.address,dual.address])
const guard=await named('VaultOwnerGuard',[vault.address,deployer])
await write(vault,'turnOnDepositLimits')
await write(vault,'setShieldVerifier',[shieldI.address])
await write(vault,'setDepositLimit',[asset,...capsForAsset])
await write(vault,'transferOwnership',[guard.address])
await write(vault,'endSetup')
await write(guard,'acceptVaultOwnership')
if(controller.toLowerCase()!==deployer.toLowerCase())await write(guard,'transferController',[controller])
const read=(contract,functionName,args=[])=>pub.readContract({address:contract.address,abi:contract.abi,functionName,args})
const [owner,setup,limits,shieldAddress,verifierAddress,caps,target,liveController,pendingController,bytecode]=await Promise.all([
  read(vault,'owner'),read(vault,'setupMode'),read(vault,'depositLimitsOn'),read(vault,'shieldVerifier'),read(vault,'verifier'),
  read(vault,'depositLimit',[asset]),read(guard,'vault'),read(guard,'controller'),read(guard,'pendingController'),pub.getCode({address:vault.address}),
])
const same=(a,b)=>a.toLowerCase()===b.toLowerCase()
if(!bytecode||!same(owner,guard.address)||!same(target,vault.address)||setup||!limits||
  !same(shieldAddress,shieldI.address)||!same(verifierAddress,dual.address)||
  caps[0]!==capsForAsset[0]||caps[1]!==capsForAsset[1]||!same(liveController,deployer)||
  !same(pendingController,same(controller,deployer)?zeroAddress:controller)) throw new Error('Deployment verification failed. Do not enable the UI.')
if(live)closeSync(journalFd)
console.log(JSON.stringify({local,chainId:id,asset,symbol,depositCaps:caps.map(String),pool:vault.address,poolBlock:String(vault.block),codeHash:keccak256(bytecode),guard:guard.address,controller:liveController,pendingController,gasPaidHype:formatEther(gasPaid),transactions},null,2))
