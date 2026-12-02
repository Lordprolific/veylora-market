import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import solc from 'solc'
import { circuitArtifactFiles } from '@gloamtrade/sdk'
import { createPublicClient, createWalletClient, defineChain, formatEther, getAddress, http, isAddress, keccak256, parseEther, zeroAddress } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

const EXPECTED_SOURCE = '0879ef37d9f85c80cab2d36589367eb8afeb7e9e'
const id = 99801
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

const rpc=local?'http://127.0.0.1:4778':'https://testnet-rpc.elysium.kinetiq.xyz'
const chain=defineChain({id,name:'Elysium Testnet',testnet:true,nativeCurrency:{name:'Test HYPE',symbol:'HYPE',decimals:18},rpcUrls:{default:{http:[rpc]}}})
const transport=http(rpc,{timeout:22_000,retryCount:0})
const pub=createPublicClient({chain,transport,pollingInterval:local?50:1_250})
if(await pub.getChainId()!==id) throw new Error('For safety, this deployment requires chain 99801.')
const key=process.env.HYPE_TESTNET_DEPLOYER_KEY
if(live&&!/^0x[\da-f]{64}$/i.test(key??'')) throw new Error('A disposable testnet-only signer is required.')
const account=local?(await createWalletClient({chain,transport}).getAddresses())[0]:privateKeyToAccount(key)
const deployer=typeof account==='string'?account:account.address
if (!deployer) throw new Error('No test deployer found.')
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
const output=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources,settings:{optimizer:{enabled:true,runs:200},evmVersion:'shanghai',outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}}})))
if(output.errors?.some(e=>e.severity==='error'))throw new Error('Pinned Gloam contracts did not compile.')
const contracts=Object.assign({},...Object.values(output.contracts))
const transactions={}
let gasPaid=0n
async function confirm(label,hash){
  transactions[label]=hash
  const receipt=await pub.waitForTransactionReceipt({hash,confirmations:local?1:2,timeout:90_000})
  if(receipt.status!=='success')throw new Error(`Deployment step failed: ${label}. Hash ${hash}`)
  gasPaid+=receipt.gasUsed*receipt.effectiveGasPrice
  console.error(`${label}: ${hash}`)
  return receipt
}
async function deploy(label,abi,bytecode,args=[]){
  const hash=await signer.deployContract({abi,bytecode,args})
  const receipt=await confirm(label,hash)
  if(!receipt.contractAddress)throw new Error(`Missing deployed address: ${label}`)
  return {address:receipt.contractAddress,block:receipt.blockNumber,abi}
}
async function named(name,args=[]){const c=contracts[name];return deploy(name,c.abi,'0x'+c.evm.bytecode.object,args)}
async function write(c,name,args=[]){
  const {request}=await pub.simulateContract({address:c.address,abi:c.abi,account:deployer,functionName:name,args})
  return confirm(name,await signer.writeContract({...request,account}))
}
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
await write(vault,'setDepositLimit',[zeroAddress,parseEther('0.1'),parseEther('10')])
await write(vault,'transferOwnership',[guard.address])
await write(vault,'endSetup')
await write(guard,'acceptVaultOwnership')
if(controller.toLowerCase()!==deployer.toLowerCase())await write(guard,'transferController',[controller])
const read=(contract,functionName,args=[])=>pub.readContract({address:contract.address,abi:contract.abi,functionName,args})
const [owner,setup,limits,shieldAddress,verifierAddress,caps,target,liveController,pendingController,bytecode]=await Promise.all([
  read(vault,'owner'),read(vault,'setupMode'),read(vault,'depositLimitsOn'),read(vault,'shieldVerifier'),read(vault,'verifier'),
  read(vault,'depositLimit',[zeroAddress]),read(guard,'vault'),read(guard,'controller'),read(guard,'pendingController'),pub.getCode({address:vault.address}),
])
const same=(a,b)=>a.toLowerCase()===b.toLowerCase()
if(!bytecode||!same(owner,guard.address)||!same(target,vault.address)||setup||!limits||
  !same(shieldAddress,shieldI.address)||!same(verifierAddress,dual.address)||
  caps[0]!==parseEther('0.1')||caps[1]!==parseEther('10')||!same(liveController,deployer)||
  !same(pendingController,same(controller,deployer)?zeroAddress:controller)) throw new Error('Deployment verification failed. Do not enable the UI.')
console.log(JSON.stringify({local,chainId:id,pool:vault.address,poolBlock:String(vault.block),codeHash:keccak256(bytecode),guard:guard.address,controller:liveController,pendingController,gasPaidHype:formatEther(gasPaid),transactions},null,2))
