import '@fontsource-variable/inter-tight/wght.css'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics } from '@vercel/analytics/react'
import App from './App'
import './styles.css'
import SiteMotion from './SiteMotion'
import './site-unity.css'
import './neon-atmosphere.css'

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /><SiteMotion /><Analytics /></React.StrictMode>)
