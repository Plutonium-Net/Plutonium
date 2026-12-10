import Clock from '@/components/clock/clock'
import SocialLinks from '@/components/social-links/social-links'
import CopyCheck from './copy-check'
import './download-page.css'

const SIZE = typeof __PLU_SIZE__ === 'string' ? __PLU_SIZE__ : ''
const SVG_SIZE = typeof __PLU_SVG_SIZE__ === 'string' ? __PLU_SVG_SIZE__ : ''
const XHTML_SIZE = typeof __PLU_XHTML_SIZE__ === 'string' ? __PLU_XHTML_SIZE__ : ''

const FILES = [
  { file: 'plutonium.html', label: 'HTML', size: SIZE, primary: true },
  { file: 'plutonium.svg', label: 'SVG', size: SVG_SIZE },
  { file: 'plutonium.xhtml', label: 'XHTML', size: XHTML_SIZE },
]

type DownloadButtonProps = {
  file: string
  label: string
  size: string
  primary?: boolean
}

function DownloadButton({ file, label, size, primary = false }: DownloadButtonProps) {
  return (
    <a
      className={`download-page__action${primary ? ' is-primary' : ''}`}
      href={`./${file}`}
      download={file}
      aria-label={size ? `Download the ${label} version (${size})` : `Download the ${label} version`}
    >
      <svg
        className="download-page__icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 4v11" />
        <path d="m7 10 5 5 5-5" />
        <path d="M5 20h14" />
      </svg>
      <span>Download {label}</span>
      {size ? <span className="download-page__size">{size}</span> : null}
    </a>
  )
}

export default function DownloadPage() {
  return (
    <>
      <main className="download-page">
        <div className="download-page__inner">
          <h1 className="download-page__mark">Plutonium</h1>
          <p className="download-page__sub">One file. Every app. Always the latest build.</p>

          <div className="download-page__files">
            {FILES.map((entry) => (
              <DownloadButton key={entry.file} {...entry} />
            ))}
          </div>

          <p className="download-page__lede">
            Each file is a few kilobytes and loads the shell, the game library, media, Stelena AI, the
            app catalog and the Compaxy browser from the CDN, so it always runs the latest build.
            Save one and open it with a double-click.
          </p>

          <a className="download-page__ghost" href="./plutonium.html">
            Open in browser
          </a>

          <CopyCheck />
        </div>
      </main>

      <Clock />
      <SocialLinks />
    </>
  )
}
