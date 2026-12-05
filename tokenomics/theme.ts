const media = matchMedia('(prefers-color-scheme: light)')
function syncTheme() {
  let choice: string | null = null
  try { choice = localStorage.getItem('veylora-theme') } catch {}
  document.documentElement.dataset.theme = choice === 'light' || choice === 'dark'
    ? choice
    : media.matches ? 'light' : 'dark'
}
syncTheme()
media.addEventListener('change', syncTheme)
addEventListener('storage', syncTheme)
