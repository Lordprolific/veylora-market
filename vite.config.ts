import { socialCards } from './scripts/social-cards.mjs'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

if (process.env.VERCEL_ENV && (process.env.VITE_SUPABASE_URL !== 'https://qslnhdirvwkeqwztptmp.supabase.co' || process.env.VERCEL_ENV !== 'preview' ||
    process.env.VERCEL_GIT_COMMIT_REF !== 'dot/usdc-dual-vault-candidate')) {
  throw new Error('This mainnet review build is restricted to the preview branch.')
}

const require = createRequire(import.meta.url)

export default defineConfig({
  ...(process.env.VERCEL_ENV === 'preview' ? { worker: { format: 'es' as const } } : {}),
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
      transformIndexHtml: {
        order: 'pre',
        handler(html, context) {
          if (process.env.VERCEL_ENV !== 'production') return html
          const match = /^\/(roadmap|tokenomics)\/index\.html$/.exec(context.path)
          if (!match) return html
          return html.replace(
            /<meta name="robots" content="noindex(?:,nofollow)?">/,
            `<link rel="canonical" href="https://veyloramarket.xyz/${match[1]}/">`,
          )
        },
      },
    },
  ],
  define: { __VEY_MARKET_PREVIEW__: JSON.stringify(process.env.VERCEL_ENV === 'preview') },
  build: {
    rollupOptions: {
      input: {
        main: resolve(process.cwd(), 'index.html'),
        ...(process.env.VERCEL_ENV === 'preview'
          ? { mainnetPreview: resolve(process.cwd(), 'mainnet-preview/index.html'), mainnetWorkspace: resolve(process.cwd(), 'mainnet-workspace/index.html') } : {}),
        claim: resolve(process.cwd(), 'claim/index.html'),
        giveaway: resolve(process.cwd(), 'giveaway/index.html'),
        howItWorks: resolve(process.cwd(), 'how-it-works/index.html'),
        about: resolve(process.cwd(), 'about/index.html'),
        ...(process.env.VERCEL_ENV !== 'production' || process.env.VITE_HYPE_BRIDGE_ENABLED === 'true'
          ? { privateBridge: resolve(process.cwd(), 'private-bridge/index.html') } : {}),
        roadmap: resolve(process.cwd(), 'roadmap/index.html'),
        tokenomics: resolve(process.cwd(), 'tokenomics/index.html'),
        privacy: resolve(process.cwd(), 'privacy/index.html'),
        terms: resolve(process.cwd(), 'terms/index.html'),
        riskDisclosures: resolve(process.cwd(), 'risk-disclosures/index.html'),
        faq: resolve(process.cwd(), 'faq/index.html'),
        contact: resolve(process.cwd(), 'contact/index.html'),
      },
    },
  },
})
