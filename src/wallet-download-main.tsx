import '@fontsource-variable/inter-tight/wght.css'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics } from '@vercel/analytics/react'
import SiteFooter from './SiteFooter'
import SiteMotion from './SiteMotion'
import './site-unity.css'
import './wallet-download.css'

createRoot(document.getElementById('root')!).render(
  <React.StrictMode><SiteFooter /><SiteMotion /><Analytics /></React.StrictMode>,
)
