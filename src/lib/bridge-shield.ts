// Experimental, one way only. No RPC, wallet, funding or signing ability.
import {
  buildShieldBoundIntent, CIRCUIT_SHA256, noteCommitmentPoseidon,
  PQ_ARTIFACTS, pqProver, pqWasmBackend,
} from '@gloamtrade/sdk'
import { encodeFunctionData, keccak256, parseAbi, sha256, size, zeroAddress, type Hex } from 'viem'
import { INBOX, SOURCE_CHAIN, TARGET_CHAIN } from './elysium-bridge-tracker.ts'
import { parseVaultPaymentAmount } from './vault-payment-assets.ts'

const pool = '0x10c4b04c78c9d4713877f36f0ded13ac61f487e1'
const shield = parseAbi(['function shieldBound(address,uint256,bytes32,bytes) payable'])
const inbox = parseAbi(['function createRetryableTicket(address,uint256,uint256,address,address,uint256,uint256,bytes) payable returns (uint256)'])
export type ArtifactReader = (name: string) => Promise<Uint8Array>
export async function shieldEngine(read: ArtifactReader) {
  async function checked(file: string, digest: string) {
    const data = await read(file)
    if (sha256(data) !== '0x'+digest) throw Error('Invalid proof artifact')
    return data
  }
  const {prover,blob:{shield:spec}} = PQ_ARTIFACTS
  const [binary,blob,wasm] = await Promise.all([
    checked(prover.file,prover.sha256),checked(spec.file,spec.sha256),
    checked('shield.wasm',CIRCUIT_SHA256.wasm.shield),
  ])
  const backend = await pqWasmBackend(binary)
  await backend.loadCircuit('shield',blob)
  const prove = pqProver({backend,circuit:'shield',load:async()=>({blob,wasm})})
  async function verify(commitment: Hex, amount: bigint, proof: Hex) {
    if (!/^0x[a-f0-9]{64}$/.test(commitment) || !/^0x(?:[a-f0-9]{2})+$/.test(proof) ||
       !await backend.verify('shield',proof,[BigInt(commitment).toString(),amount.toString(),'0'])) {
      throw Error('Invalid shield proof')
    }
  }
  return {
    async create(input:string) {
      const {units} = parseVaultPaymentAmount(input,'HYPE')
      const {exec,note} = await buildShieldBoundIntent({chainId:TARGET_CHAIN,poolAddress:pool,amountWei:units,prove})
      const proof = exec.args[3] as Hex
      if (await noteCommitmentPoseidon(note.secretField,units,zeroAddress) !== BigInt(note.commitment))
        throw Error('Note binding failed')
      await verify(note.commitment,units,proof)
      // Explicit allowlist. Never serialise the SDK intent (it contains the note).
      // This lab discards the spend secret. Never fund an experimental request.
      return {commitment:note.commitment,proof}
    },
    async inspect(input:string, request:{commitment:Hex;proof:Hex}) {
      const {units} = parseVaultPaymentAmount(input,'HYPE')
      const {commitment,proof} = request
      await verify(commitment,units,proof)
      const data = encodeFunctionData({abi:shield,functionName:'shieldBound',args:[zeroAddress,units,commitment,proof]})
      // Sizing only. Zero fee/refund placeholders. Do not expose sendable calldata.
      const envelope = encodeFunctionData({abi:inbox,functionName:'createRetryableTicket',
        args:[pool,units,0n,zeroAddress,zeroAddress,0n,0n,data]})
      return {source:SOURCE_CHAIN,destination:TARGET_CHAIN,inbox:INBOX,pool,commitment,
        proofBytes:size(proof),payloadBytes:size(data),envelopeBytes:size(envelope),digest:keccak256(data)}
    }
  }
}
