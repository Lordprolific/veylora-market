// Static metadata only. No payment data, query strings or URL fragments enter a card.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const cards = {
  giveaway: ['Private giveaway', 'One person can claim this gift in their VeyLora Vault.'],
  claim: ['Private payment', 'Open this link in the Vault that created your receive tag.'],
  invoice: ['Payment request', 'Review the recipient and amount before paying a private invoice.'],
  vault: ['VeyLora Vault', 'Send and receive private payments on Elysium.'],
  market: ['VeyLora Market', 'Bid privately. Trade globally.'],
}

export function socialCards() {
  return {
    name: 'veylora-social-cards',
    apply: 'build',
    writeBundle({dir}) {
      const preview = process.env.VERCEL_ENV === 'preview'
      const host = preview ? (process.env.VERCEL_BRANCH_URL || 'veylora-market-git-dot-usdc-dual-vault-candidate-veylora7.vercel.app') : 'veyloramarket.xyz'
      if (!/^[a-z0-9.-]+$/i.test(host)) throw Error('Invalid card host')
      function page(html, route, kind, label) {
        const [heading, copy] = cards[kind]
        const title = label || (kind === 'market' ? heading : heading + ' | VeyLora')
        const description = ['claim','giveaway','invoice'].includes(kind)
          ? (route.startsWith('/veylora/') ? 'VEYLORA' : route.startsWith('/usdc/') ? 'USDC' : 'HYPE') + ' on Elysium. ' + copy : copy
        const image = 'https://' + host + '/social/' + kind + '-v2.jpg?mono=3'
        const values = {
          'og:type':'website','og:site_name':'VeyLora Market','og:url':'https://' + host + route,
          'og:title':title,'og:description':description,'og:image':image,'og:image:secure_url':image,
          'og:image:type':'image/jpeg','og:image:width':'1200','og:image:height':'630','og:image:alt':heading,
          'twitter:card':'summary_large_image','twitter:site':'@veyloramarket','twitter:title':title,
          'twitter:description':description,'twitter:image':image,'twitter:image:alt':heading,
        }
        const meta = Object.entries(values).map(([key,value]) =>
          '<meta ' + (key.startsWith('og:') ? 'property' : 'name') + '="' + key + '" content="' + value + '">').join('\n')
        return html.replace(/<meta\s+(?:property|name)=["'](?:og:|twitter:)[^>]*>/gi,'')
          .replace(/<meta charset=[^>]*>/i,'')
          .replace(/<head>/i,'<head>\n<meta charset="utf-8">\n'+meta+'\n')
      }
      const main = readFileSync(join(dir,'index.html'),'utf8')
      for (const [route,kind] of Object.entries({'/veylora/vault':'vault','/veylora/invoice':'invoice','/invoice':'invoice','/usdc/invoice':'invoice','/vault':'vault','/usdc/vault':'vault','/dashboard':'vault','/marketplace':'market','/explore':'market'})) {
        const html = page(main,route,kind).replace(/<link rel="canonical"[^>]*>/,'')
        writeFileSync(join(dir,'social',route.slice(1).replace('/','-')+'.html'),html)
      }
      for (const folder of ['',...readdirSync(dir,{withFileTypes:true}).filter(f=>f.isDirectory()).map(f=>f.name)]) {
        const file = join(dir,folder,'index.html')
        if (folder && !readdirSync(join(dir,folder)).includes('index.html')) continue
        const html = readFileSync(file,'utf8')
        const kind = folder === 'claim' || folder === 'giveaway' ? folder : 'market'
        const label = folder && kind === 'market' ? html.match(/<title>([^<]*)<\/title>/i)?.[1] : undefined
        writeFileSync(file,page(html,'/'+folder,kind,label))
        if (kind !== 'market') for (const token of ['usdc','veylora']) writeFileSync(join(dir,'social',token+'-'+kind+'.html'),page(html,'/'+token+'/'+folder,kind))
      }
    },
  }
}
