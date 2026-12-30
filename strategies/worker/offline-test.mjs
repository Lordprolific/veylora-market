// No network or signing. Validate the installed SDK's wallet creation request.
import assert from 'node:assert/strict'
import {PrivyClient} from '@privy-io/node'
import {createViemAccount} from '@privy-io/node/viem'
import {toFunctionSelector} from 'viem'
let body
const client=new PrivyClient({appId:'test',appSecret:'test',apiUrl:'http://127.0.0.1:1',fetch:async(url,options)=>{
 body=JSON.parse(options.body)
 return Response.json({id:'id',address:'0x0000000000000000000000000000000000000001'})
}})
const data={chain_type:'ethereum',owner_id:'owner',additional_signers:[{signer_id:'worker',override_policy_ids:['policy']}]}
const wallet=await client.wallets().create({...data,idempotency_key:'test-wallet-creation'})
assert.deepEqual(body,data)
assert.equal(createViemAccount(client,{walletId:wallet.id,address:wallet.address}).address,wallet.address)
assert.equal(toFunctionSelector('rebalance()'),'0x7d7c2a1c')
console.log('Privy SDK request shape and adapter passed with a stub transport')
