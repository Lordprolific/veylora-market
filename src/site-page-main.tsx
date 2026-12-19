import '@fontsource-variable/inter-tight/wght.css'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics } from '@vercel/analytics/react'
import SitePage from './SitePage'
import './styles.css'
import SiteMotion from './SiteMotion'
import './site-unity.css'
import './neon-atmosphere.css'
import './help.css'

createRoot(document.getElementById('root')!).render(<React.StrictMode><SitePage /><SiteMotion /><Analytics /></React.StrictMode>)
