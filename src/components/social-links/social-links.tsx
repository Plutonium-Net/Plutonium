import './social-links.css'

const COMMIT_URL = `https://github.com/Plutonium-Net/Plutonium/commit/${__PLU_COMMIT__}`

/* Bottom-right corner: the build stamp, linking to the commit on GitHub. The
   online count and the Lite link live in the bottom-left cluster. */
export default function SocialLinks() {
  return (
    <nav className="social-links" aria-label="Plutonium build">
      <a
        className="social-links__build"
        href={COMMIT_URL}
        target="_blank"
        rel="noopener noreferrer"
        title={`Commit ${__PLU_COMMIT__} on GitHub`}
      >
        Build: {__PLU_COMMIT__}
      </a>
    </nav>
  )
}
