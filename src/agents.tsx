import { createRoot } from 'react-dom/client'
import './styles.css'
import MarketNavigation from './MarketNavigation'
import SiteFooter from './SiteFooter'
import SiteMotion from './SiteMotion'
import './site-unity.css'
import './neon-atmosphere.css'
import './agents.css'

// Keep the connector on its own entry so setup never starts the wallet or analytics.
createRoot(document.getElementById('agent-navigation')!).render(<MarketNavigation agents />)
createRoot(document.getElementById('agent-footer')!).render(<><SiteFooter featured /><SiteMotion /></>)
