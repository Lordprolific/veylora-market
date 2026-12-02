import '@fontsource-variable/inter-tight/wght.css'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics } from '@vercel/analytics/react'
import TestnetGuide from './TestnetGuide'
import SiteFooter from './SiteFooter'

import SiteMotion from './SiteMotion'
import './site-unity.css'

createRoot(document.getElementById('root')!).render(
  <React.StrictMode><TestnetGuide /><SiteFooter /><SiteMotion /><Analytics /></React.StrictMode>,
)
