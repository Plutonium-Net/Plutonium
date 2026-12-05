import { LINKS } from "../data/content";
import GlassSurface from "./reactbits/GlassSurface";

export default function Footer() {
  return (
    <footer className="site-footer">
      <GlassSurface
        className="footer-glass"
        width="100%"
        height="auto"
        borderRadius={30}
        borderWidth={0.045}
        blur={16}
        displace={0.45}
        backgroundOpacity={0.07}
        saturation={1.2}
        distortionScale={-160}
      >
        <div className="footer-card">
          <h2>Come and see it</h2>
          <p>Open Plutonium in a tab, or come say hi first. Both are free.</p>
          <div className="cta-row">
            <a className="btn btn-primary" href={LINKS.app}>
              <i className="fa-solid fa-compass" aria-hidden="true" /> Open Plutonium
            </a>
            <a
              className="btn btn-discord"
              href={LINKS.discord}
              target="_blank"
              rel="noopener noreferrer"
            >
              <i className="fa-brands fa-discord" aria-hidden="true" /> Join the Discord
            </a>
          </div>
        </div>
      </GlassSurface>

      <div className="footer-links">
        <a className="ft-tag" href={LINKS.app}>
          Plutonium Network
        </a>
        <span>·</span>
        <a href={LINKS.github} target="_blank" rel="noopener noreferrer">
          GitHub
        </a>
        <span>·</span>
        <a href={LINKS.discord} target="_blank" rel="noopener noreferrer">
          Discord
        </a>
      </div>

      <div className="ft-legal">© 2026 Plutonium Network. All rights reserved.</div>
    </footer>
  );
}
