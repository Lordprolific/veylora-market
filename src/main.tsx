import '@fontsource-variable/inter-tight/wght.css'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics } from '@vercel/analytics/react'
import App from './App'
import './styles.css'
import SiteMotion from './SiteMotion'
import { captureVaultEntry } from './lib/hype-payment-links'
import './site-unity.css'
import './neon-atmosphere.css'
import './mobile-forms.css'

const ownerRoute = window.location.pathname.replace(/\/$/, '') === '/owner'
if (!ownerRoute) {
  captureVaultEntry()
  window.addEventListener('hashchange', captureVaultEntry)
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App />{!ownerRoute && <><SiteMotion /><Analytics /></>}</React.StrictMode>)
