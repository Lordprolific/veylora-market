import { createRoot } from 'react-dom/client'
import LaunchCountdown from './LaunchCountdown'

const slot = document.getElementById('editorial-launch-countdown')
if (slot) createRoot(slot).render(<LaunchCountdown compact />)
