import Glass from "./Glass";
import Icon from "./Icon";
import ParticleText from "./particle-text/ParticleText";

const PILLS = ["Compaxy proxy", "Stelena AI", "Cloud gaming", "Virtual machines", "Clips"];

const WORDMARK = "Plutonium Network";

const PARTICLES = {
  particleSize: 2,
  density: 4,
  color: "currentColor",
  highlightColor: "#fafafa",
  highlightMode: "motion",
  shape: "square",
  intro: "spiral",
  scatter: 320,
  gatherDuration: 1400,
  stagger: 420,
  clickBurst: true,
  burstStrength: 1,
  pointerRepel: 70,
  repelRadius: 110,
  idleDrift: 0.7,
  fontSize: "clamp(3rem, 9.6vw, 6.6rem)",
  fontWeight: 400,
  fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  glow: false,
};

export default function Hero({ theme }) {
  return (
    <section className="hero">
      <img className="hero-logo" src={theme.logo} alt="Plutonium Network logo" />

      <h1>
        <a className="brand-link" href="https://plutoniumnet.work/">
          <ParticleText className="hero-particles" text={WORDMARK} {...PARTICLES} />
          <span className="hero-title-static" aria-hidden="true">
            {WORDMARK}
          </span>
        </a>
      </h1>

      <p className="tagline">
        A whole browser in one tab: games, a proxy that keeps up, cloud gaming, streamed desktops,
        AI, films and clips. Rebuilt from the ground up in React, so it moves faster and looks
        better doing it.
      </p>

      <div className="cta-row">
        <a className="btn btn-primary" href="https://plutoniumnet.work/">
          Open Plutonium
          <Icon name="launch" />
        </a>
        <Glass className="btn-icon-glass" radius={24} width={48} height={48} refraction={false}>
          <a
            className="btn-icon"
            href="https://github.com/Plutonium-Net/Plutonium"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="View source"
            title="View source"
          >
            <Icon name="github" />
          </a>
        </Glass>
        <Glass className="btn-icon-glass" radius={24} width={48} height={48} refraction={false}>
          <a
            className="btn-icon"
            href="https://discord.gg/R3dJ7hpUXX"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Join the Discord"
            title="Join the Discord"
          >
            <Icon name="discord" />
          </a>
        </Glass>
      </div>

      <div className="pill-strip">
        {PILLS.map((pill) => (
          <Glass className="pill-glass" radius={999} width="auto" refraction={false} key={pill}>
            <span className="pill">{pill}</span>
          </Glass>
        ))}
      </div>
    </section>
  );
}
