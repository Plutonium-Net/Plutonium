import OnlineCount from '@/components/online-count/online-count'
import './home-footer.css'

/* Bottom-left cluster: who is online, and the way to the Lite build. */
export default function HomeFooter({ hidden = false }: { hidden?: boolean }) {
  return (
    <div className={`home-footer${hidden ? ' is-hidden' : ''}`} aria-hidden={hidden || undefined}>
      <a
        className="home-footer__lite"
        href="https://lite.plutoniumnet.work"
        target="_blank"
        rel="noopener noreferrer"
        title="Lite version: a tiny client that loads the latest build from the CDN"
      >
        <svg className="home-footer__lite-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" />
        </svg>
        <span className="home-footer__lite-text">Lite version</span>
      </a>
      <span className="home-footer__sep" aria-hidden="true" />
      <OnlineCount hidden={hidden} />
    </div>
  )
}
