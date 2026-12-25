import CopyCheck from './copy-check'
import './download-page.css'

const SIZE = typeof __PLU_SIZE__ === 'string' ? __PLU_SIZE__ : ''
const SVG_SIZE = typeof __PLU_SVG_SIZE__ === 'string' ? __PLU_SVG_SIZE__ : ''
const XHTML_SIZE = typeof __PLU_XHTML_SIZE__ === 'string' ? __PLU_XHTML_SIZE__ : ''
const COMMIT = typeof __PLU_COMMIT__ === 'string' ? __PLU_COMMIT__ : ''

/* Match src/lib/scheme.ts and src/shell/wallpaper.tsx. Each page load picks a
   random scheme, and the wallpaper that goes with it, like the lock screen of
   the main UI. */
const WALLPAPERS: Record<string, string> = {
  caelestia: '/wallpapers/road.jpg',
  'catppuccin-mocha': '/wallpapers/mocha.png',
  'orange-grey': '/wallpapers/orange-grey.png',
  black: '/wallpapers/black.png',
  'crimson-blood': '/wallpapers/red.jpg',
  'cunning-beauty': '/wallpapers/black.png',
  'verdant-eclipse': '/wallpapers/verdant-eclipse.jpg',
  'sapphire-void': '/wallpapers/sapphire-void.jpg',
  'rose-quartz-noir': '/wallpapers/rose-quartz-noir.jpg',
  'amber-nocturne': '/wallpapers/amber-nocturne.jpg',
  'argent-teal': '/wallpapers/argent-teal.jpg',
}
const SCHEMES = Object.keys(WALLPAPERS)

const SCHEME = SCHEMES[Math.floor(Math.random() * SCHEMES.length)]
const WALLPAPER = WALLPAPERS[SCHEME]
if (typeof document !== 'undefined') document.documentElement.dataset.scheme = SCHEME

const FILES = [
  { file: 'plutonium.html', label: 'HTML', size: SIZE, primary: true },
  { file: 'plutonium.svg', label: 'SVG', size: SVG_SIZE },
  { file: 'plutonium.xhtml', label: 'XHTML', size: XHTML_SIZE },
]

function DownloadIcon() {
  return (
    <svg
      className="dl-action__icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 4v11" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 20h14" />
    </svg>
  )
}

export default function DownloadPage() {
  return (
    <div className="download-page">
      <img className="dl-bg" src={WALLPAPER} alt="" draggable={false} />
      <div className="dl-shade" aria-hidden="true" />
      <main className="dl-card glass-strong">
        <header className="dl-head">
          <span className="dl-mark">
            <img src="/icon-white.png" alt="" width={34} height={34} draggable={false} />
          </span>
          <span className="dl-chip">single file build</span>
        </header>
        <h1 className="dl-title">Plutonium</h1>
        <p className="dl-sub">One file. Every app. Always the latest build.</p>

        <div className="dl-files">
          {FILES.map((entry) => (
            <a
              key={entry.file}
              className={`dl-action${entry.primary ? ' is-primary' : ''}`}
              href={`./${entry.file}`}
              download={entry.file}
              aria-label={entry.size ? `Download the ${entry.label} version (${entry.size})` : `Download the ${entry.label} version`}
            >
              <DownloadIcon />
              <span className="dl-action__label">
                <span className="dl-action__kind">{entry.label}</span>
                <span className="dl-action__file">{entry.file}</span>
              </span>
              {entry.size ? <span className="dl-action__size">{entry.size}</span> : null}
            </a>
          ))}
        </div>

        <p className="dl-lede">
          Each file is a few kilobytes and loads the shell, the game library, media, Stelena AI, the
          app catalog and the Compaxy browser from the CDN, so it always runs the latest build. Save
          one and open it with a double-click.
        </p>

        <div className="dl-links">
          <a className="dl-ghost" href="./plutonium.html">
            Open in browser
          </a>
        </div>

        <CopyCheck />
      </main>

      <footer className="dl-foot">
        {COMMIT && (
          <a
            className="dl-foot__link"
            href={`https://github.com/Plutonium-Net/Plutonium/commit/${COMMIT}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            build <span className="dl-foot__sha">{COMMIT}</span>
          </a>
        )}
        <a className="dl-foot__link" href="https://discord.gg/plutonium" target="_blank" rel="noopener noreferrer">
          Discord
        </a>
      </footer>
    </div>
  )
}
