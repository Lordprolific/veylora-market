import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { socialCards } from '../scripts/social-cards.mjs'

test('payment share cards are static, asset-specific and point at the right deployment', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cards-'))
  try {
    mkdirSync(join(dir, 'social'))
    for (const folder of ['', 'claim', 'giveaway']) {
      if (folder) mkdirSync(join(dir, folder))
      writeFileSync(join(dir, folder, 'index.html'), readFileSync(join(folder, 'index.html')))
    }
    for (const env of ['preview','production']) {
      process.env.VERCEL_ENV = env
      process.env.VERCEL_BRANCH_URL = 'example.vercel.app'
      socialCards().writeBundle({dir})
      for (const kind of ['claim','giveaway','invoice']) for (const asset of ['usdc','veylora','hype']) {
        const file = asset !== 'hype' ? 'social/'+asset+'-'+kind+'.html' : kind === 'invoice' ? 'social/invoice.html' : kind+'/index.html'
        const html = readFileSync(join(dir,file),'utf8')
        const host = env === 'preview' ? 'example.vercel.app' : 'veyloramarket.xyz'
        assert.equal(html.match(/property="og:image"/g).length,1)
        assert.ok(html.includes('https://'+host+'/social/'+kind+'-v2.jpg?mono=3'))
        assert.ok(html.includes(asset.toUpperCase()+' on Elysium.'))
        assert.doesNotMatch(html, /testnet|elysium mainnet|preview-v1|#vault\//i)
      }
    }
  } finally { rmSync(dir,{recursive:true,force:true}) }
})
