import { ArrowUp, ArrowUpRight } from 'lucide-react'
import '@fontsource-variable/inter-tight/wght.css'
import ThemeControl from './ThemeControl'
import './site-footer.css'

const linkGroups = [
  {
    title: 'Explore',
    links: [
      { label: 'Agents', href: '/agents' },
      { label: 'Marketplace', href: '/marketplace' },
      { label: 'How it works', href: '/how-it-works' },
      { label: 'Roadmap', href: '/roadmap/' },
      { label: 'Tokenomics', href: '/tokenomics/' },
      { label: 'About', href: '/about' },
      { label: 'FAQ', href: '/faq' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { label: 'Privacy', href: '/privacy' },
      { label: 'Terms', href: '/terms' },
      { label: 'Risk disclosures', href: '/risk-disclosures' },
      { label: 'Support', href: '/contact' },
    ],
  },
  {
    title: 'Connect',
    links: [
      { label: 'Project on X', href: 'https://x.com/veyloramarket' },
      { label: 'GitHub', href: 'https://github.com/Lordprolific/veylora-market' },
      { label: 'Email', href: 'mailto:veyloramarkets@gmail.com' },
    ],
  },
]

export default function SiteFooter({ onFeedback, featured = false }: { onFeedback?: () => void; featured?: boolean }) {
  if (!featured) return <footer className="vey-footer vey-footer-compact" id="site-footer">
    <div className="vey-footer-compact-inner">
      <span>© {new Date().getFullYear()} Veylora Market</span>
      <nav aria-label="Footer navigation">
        <a href="/contact">Support</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a>
        {onFeedback && <button type="button" onClick={onFeedback}>Send feedback</button>}
      </nav>
      <ThemeControl />
    </div>
  </footer>

  return <footer className="vey-footer" id="site-footer">
    <div className="vey-footer-panel">
      <div className="vey-footer-content">
        <p className="vey-footer-tagline">Privacy infrastructure for money in motion.</p>
        <div className="vey-footer-directory">
          <div className="vey-footer-identity">
            <a href="/" className="vey-footer-brand">
              <img src="/veylora-mark.svg" alt="" width={28} height={28} />
              Veylora Market
            </a>
            <button type="button" className="vey-footer-pill" onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })}>
              Back to top <ArrowUp size={14} aria-hidden="true" />
            </button>
          </div>
          <nav aria-label="Footer navigation">
            {linkGroups.map(group => <div className="vey-footer-group" key={group.title}>
              <h2>{group.title}</h2>
              <div className="vey-footer-pills">
                {group.links.map(({ label, href }) => <a
                  key={href}
                  href={href}
                  className={href === '/marketplace' ? 'vey-footer-pill vey-footer-pill-primary' : 'vey-footer-pill'}
                >
                  {label} {href.startsWith('https://') && <ArrowUpRight size={12} aria-hidden="true" />}
                </a>)}
                {group.title === 'Connect' && onFeedback &&
                  <button type="button" className="vey-footer-pill" onClick={onFeedback}>Send feedback</button>}
              </div>
            </div>)}
          </nav>
        </div>
        <div className="vey-footer-meta">
          <span>© {new Date().getFullYear()} Veylora Market</span>
          <ThemeControl />
        </div>
      </div>
      <div className="vey-footer-art" data-scroll-reveal="0">
        <img src="/colosseum-footer.jpeg" alt="A gladiator stands at the center of the Colosseum" width={1106} height={808} loading="lazy" decoding="async" />
      </div>
    </div>
  </footer>
}
