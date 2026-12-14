export const pool = '0x10c4b04c78c9d4713877f36f0ded13ac61f487e1'
export const usdc = '0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65'
export const preview = () => process.env.VERCEL_ENV === 'production' ?
  process.env.VERCEL_GIT_COMMIT_REF === 'main' && (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL) === 'https://astlmmgjanedcixwsoqs.supabase.co' :
  process.env.VERCEL_ENV === 'preview' &&
  process.env.VERCEL_GIT_COMMIT_REF === 'dot/usdc-dual-vault-candidate' &&
  process.env.SUPABASE_URL === 'https://qslnhdirvwkeqwztptmp.supabase.co'
