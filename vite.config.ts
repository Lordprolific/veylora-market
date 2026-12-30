import { keccak256 } from 'viem'
import { compileBaskets } from './strategies/compile.mjs'
import { readFileSync } from 'node:fs'
import { isVerifiedLaunch } from './token/release-state.mjs'
import { socialCards } from './scripts/social-cards.mjs'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const production = process.env.VERCEL_ENV === 'production' && process.env.VERCEL_GIT_COMMIT_REF === 'main' &&
  process.env.VITE_SUPABASE_URL === 'https://astlmmgjanedcixwsoqs.supabase.co'
const candidate = process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_GIT_COMMIT_REF === 'dot/usdc-dual-vault-candidate' &&
  process.env.VITE_SUPABASE_URL === 'https://qslnhdirvwkeqwztptmp.supabase.co'
if (process.env.VERCEL_ENV && !production && !candidate) throw new Error('Invalid mainnet build target.')

const require = createRequire(import.meta.url)
const tokenRecord: unknown = JSON.parse(readFileSync('token/verified-launch.json', 'utf8'))
const verifiedTokenRecord = isVerifiedLaunch(tokenRecord) ? tokenRecord : null
const publicTokenRecord = JSON.stringify(verifiedTokenRecord)
const buildMainnetStatus: unknown = JSON.parse(readFileSync('public/veylora-mainnet-status.json', 'utf8'))

const factoryAddress=process.env.BASKET_FACTORY_ADDRESS
const keeperAddress=process.env.BASKET_KEEPER_ADDRESS || '0x0000000000000000000000000000000000000000'
const artifact=(!production||factoryAddress)?compileBaskets():null
const walletConfig=factoryAddress&&artifact?{
  factory:factoryAddress,keeper:keeperAddress,enable:process.env.BASKET_DEPOSITS_ENABLED==='true',
  pricingRuntime:artifact.pricing.runtime,
  registry:{abi:artifact.factory.abi,runtime:artifact.factory.runtime},
  basket:{abi:artifact.basket.abi,runtime:artifact.basket.runtime},
}:null
if(walletConfig&&(!/^0x[0-9a-fA-F]{40}$/.test(factoryAddress!)||!/^0x[0-9a-fA-F]{40}$/.test(keeperAddress)))throw Error('Invalid basket configuration')
export default defineConfig({
  worker: { format: 'es' as const },
  // circomlibjs is loaded only by the test vault. Its browser bundle still
  // imports these Node-style module names; resolve the browser implementations.
  resolve: { alias: [
    { find: /^assert$/, replacement: require.resolve('assert/') },
    { find: /^buffer$/, replacement: require.resolve('buffer/') },
    { find: /^events$/, replacement: require.resolve('events/') },
  ] },
  plugins: [
    react(),
    socialCards(),
    {
      name: 'veylora-public-editorial-pages',
      generateBundle() {
        if(candidate && !factoryAddress && artifact){
          const {bytecode,runtime}=artifact.factory
          const pricing={bytecode:artifact.pricing.bytecode,runtime:artifact.pricing.runtime,digest:keccak256(artifact.pricing.bytecode as `0x${string}`)}
          const digest=keccak256(bytecode as `0x${string}`)
          const source=readFileSync('strategies/setup.html','utf8').replace('__COMPILED_FACTORY__',JSON.stringify({bytecode,runtime,digest,pricing}))
          this.emitFile({type:'asset',fileName:'factory.html',source})
        }
        this.emitFile({ type: 'asset', fileName: 'veylora-token-status.json', source: publicTokenRecord })
      },
      transformIndexHtml: {
        order: 'pre',
        handler(html, context) {
          if (process.env.VERCEL_ENV !== 'production') return html
          if (context.path === '/token/index.html' && !isVerifiedLaunch(tokenRecord)) return html
          const match = /^\/(roadmap|tokenomics|token)\/index\.html$/.exec(context.path)
          if (!match) return html
          return html.replace(
            /<meta name="robots" content="noindex(?:,nofollow)?">/,
            `<link rel="canonical" href="https://veyloramarket.xyz/${match[1]}/">`,
          )
        },
      },
    },
  ],
  define: {
    __VEY_USERNAME_DEMO__: JSON.stringify(candidate),
    __BASKET_VISIBLE__: JSON.stringify(!!walletConfig||!production),
    __FACTORY_SETUP__: JSON.stringify(candidate&&!factoryAddress),
    __BASKET_CONFIG__: JSON.stringify(walletConfig),
    __BASKET_PRICING__: JSON.stringify(production || candidate || walletConfig ? '' : artifact!.pricing.runtime),
    __BASKET_SANDBOX__: JSON.stringify(production || candidate || walletConfig ? '' : artifact!.preview.runtime),
    __VEY_MARKET_PREVIEW__: JSON.stringify(production || candidate),
    __VEY_LAUNCH_BOOTSTRAP__: JSON.stringify({ mainnet: buildMainnetStatus, token: verifiedTokenRecord }),
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(process.cwd(), 'index.html'),
        agents: resolve(process.cwd(), 'agents/index.html'),
        ...(process.env.VERCEL_ENV === 'preview'
          ? { mainnetPreview: resolve(process.cwd(), 'mainnet-preview/index.html'), mainnetWorkspace: resolve(process.cwd(), 'mainnet-workspace/index.html') } : {}),
        claim: resolve(process.cwd(), 'claim/index.html'),
        giveaway: resolve(process.cwd(), 'giveaway/index.html'),
        howItWorks: resolve(process.cwd(), 'how-it-works/index.html'),
        about: resolve(process.cwd(), 'about/index.html'),
        ...(production || process.env.VERCEL_ENV !== 'production'
          ? { privateBridge: resolve(process.cwd(), 'private-bridge/index.html') } : {}),
        roadmap: resolve(process.cwd(), 'roadmap/index.html'),
        tokenomics: resolve(process.cwd(), 'tokenomics/index.html'),
        token: resolve(process.cwd(), 'token/index.html'),
        privacy: resolve(process.cwd(), 'privacy/index.html'),
        terms: resolve(process.cwd(), 'terms/index.html'),
        riskDisclosures: resolve(process.cwd(), 'risk-disclosures/index.html'),
        faq: resolve(process.cwd(), 'faq/index.html'),
        contact: resolve(process.cwd(), 'contact/index.html'),
      },
    },
  },
})
