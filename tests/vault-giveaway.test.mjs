import test from 'node:test'
import assert from 'node:assert/strict'
import { createGiveawayTicket, giveawayMode, readGiveawayTicket } from '../src/lib/vault-giveaway.ts'
import { parseVaultLink, vaultLink } from '../src/lib/hype-payment-links.ts'

const note = 'gloam1.' + 'ab_AB-0123'.repeat(18)
const pool = '0x' + '1'.repeat(40)
const base = 'https://veyloramarket.xyz'
test('Open giveaway is a distinct fragment-only link, not an invoice or a recipient-bound code', async () => {
  const ticket = await createGiveawayTicket(note)
  const url = new URL(vaultLink(base, { kind: 'giveaway', ticket }))
  assert.equal(url.pathname, '/dashboard')
  assert.equal(url.search, '')
  assert.equal(giveawayMode(ticket), 'open')
  assert.deepEqual(parseVaultLink(url.hash, pool), { kind: 'giveaway', ticket })
  assert.equal(await readGiveawayTicket(ticket), note)
  assert.throws(() => parseVaultLink(url.hash.replace('giveaway/', 'claim/'), pool))
})
test('Protected number retains leading zeros; wrong answer cannot open', async () => {
  const ticket = await createGiveawayTicket(note, { mode: 'digits', code: '01032006' })
  assert.equal(giveawayMode(ticket), 'digits')
  assert.equal(ticket.includes(note), false)
  assert.equal(await readGiveawayTicket(ticket, '01032006'), note)
  await assert.rejects(readGiveawayTicket(ticket, '00132006'), /did not unlock/)
  await assert.rejects(readGiveawayTicket(ticket, 'x1032006'), /digits/)
})
test('Protected text is case-insensitive and encrypted independently for each link', async () => {
  const options = { mode: 'text', code: 'Under the blue sky' }
  const [one, two] = await Promise.all([createGiveawayTicket(note, options), createGiveawayTicket(note, options)])
  assert.equal(giveawayMode(one), 'text')
  assert.notEqual(one, two)
  assert.equal(await readGiveawayTicket(one, ' UNDER THE BLUE SKY '), note)
  const i = one.length - 9
  const broken = one.slice(0, i) + (one[i] === 'A' ? 'B' : 'A') + one.slice(i + 1)
  await assert.rejects(readGiveawayTicket(broken, options.code), /did not unlock/)
})
