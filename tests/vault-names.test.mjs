import {test} from 'node:test'
import assert from 'node:assert/strict'
import {handle,leasePrice,assertDestination,fingerprint,nameClient} from '../src/lib/vault-names.ts'
test('only canonical local handles, no reserved or lookalike names',()=>{
  assert.equal(handle(' @AlEX_42 '),'alex_42')
  for(const name of ['a','@@abc','@abc.xyz','аbc','A B','support','VeyLora','Admin','x'.repeat(21)])assert.throws(()=>handle(name))
})
test('registration and renewal prices include 25 basis points once',()=>{
  for(const [name,annual] of [['abc',50125000n],['abcd',15037500n],['alice',5012500n]]){
    for(const term of [6,12,24]) assert.equal(leasePrice(name,term,1000000n),annual*BigInt(term)/12n)
  }
  assert.throws(()=>leasePrice('alice',3,1000000n))
  assert.equal(leasePrice('alice',6,1n),3n)
})
test('prevent sending to a new holder, asset, key or version',()=>{
  const old={holder:'one',asset:'HYPE',tag:'tag',name:'alice',version:2n}
  for(const field of Object.keys(old))assert.throws(()=>assertDestination(old,{...old,[field]:'different'}))
  assertDestination(old,{...old,expiry:99n})
  assert.notEqual(fingerprint('a'),fingerprint('b'))
  assert.equal(nameClient('0x00',undefined,'HYPE',async()=>{}),null)
})
