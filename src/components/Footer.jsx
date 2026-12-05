import { LINKS } from "../data/content";
import Icon from "./Icon";

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-glass">
        <div className="footer-card">
          <h2>Come and see it</h2>
          <p>Open Plutonium in a tab, or come say hi first. Both are free.</p>
          <div className="cta-row">
            <a className="btn btn-primary" href={LINKS.app}>
              <Icon name="compass" /> Open Plutonium
            </a>
            <a
              className="btn btn-discord"
              href={LINKS.discord}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="discord" /> Join the Discord
            </a>
          </div>
        </div>
      </div>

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
