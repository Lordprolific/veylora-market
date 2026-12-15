// Match ThemeControl without changing an existing site preference.
const system = window.matchMedia('(prefers-color-scheme: light)')
function applyBridgeTheme() {
  let choice = 'auto'
  try { choice = localStorage.getItem('veylora-theme') ?? 'auto' } catch { /* System fallback */ }
  const theme = choice === 'dark' || choice === 'light' ? choice : system.matches ? 'light' : 'dark'
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme === 'light' ? '#ffffff' : '#060711')
  return choice === 'dark' || choice === 'light' ? choice : 'system'
}
export const bridgeAppearance = applyBridgeTheme()
system.addEventListener('change',applyBridgeTheme)
