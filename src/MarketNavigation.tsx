import LaunchCountdown from './LaunchCountdown'
import './homepage.css'

export default function MarketNavigation({ agents = false }: { agents?: boolean }) {
  return <>
    <a className="brand" href="/" aria-label="VeyLora home">
      <span className="mark"><img src="/veylora-mark.svg" alt=""/></span>
      <span><b>VEYLORA</b></span>
    </a>
    <nav className="editorial-nav" aria-label="Main navigation">
      <a href="/how-it-works">How it works</a>
      <a href={agents ? '/#requests' : '#requests'}>Open requests</a>
      <a href="/agents" aria-current={agents ? 'page' : undefined}>Agents</a>
      <a href="/dashboard">Dashboard</a>
    </nav>
    <LaunchCountdown />
  </>
}
