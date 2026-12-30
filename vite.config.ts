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
    __BASKET_TESTING__: JSON.stringify(!production),
    __BASKET_SANDBOX__: JSON.stringify(production ? '' : compileBaskets().preview.runtime),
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
