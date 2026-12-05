import GlassSurface from "./reactbits/GlassSurface";

const PILLS = ["Compaxy proxy", "Stelena AI", "Cloud gaming", "Virtual machines", "Clips"];

export default function Hero({ theme }) {
  return (
    <section className="hero">
      <GlassSurface
        className="hero-glass"
        width={150}
        height={150}
        borderRadius={44}
        borderWidth={0.075}
        blur={12}
        brightness={54}
        opacity={0.9}
        displace={0.5}
        backgroundOpacity={0.05}
        saturation={1.25}
        distortionScale={-240}
      >
        <img className="hero-logo" src={theme.logo} alt="Plutonium Network logo" />
      </GlassSurface>

      <h1>
        <a className="brand-link" href="https://plutoniumnet.work/">
          Plutonium Network
        </a>
      </h1>

      <p className="tagline">
        A whole browser in one tab: games, a proxy that keeps up, cloud gaming, streamed desktops,
        AI, films and clips. Rebuilt from the ground up in React, so it moves faster and looks
        better doing it.
      </p>

      <div className="cta-row">
        <a className="btn btn-primary" href="https://plutoniumnet.work/">
          <i className="fa-solid fa-compass" aria-hidden="true" /> Open Plutonium
        </a>
        <a
          className="btn btn-ghost"
          href="https://github.com/Plutonium-Net/Plutonium"
          target="_blank"
          rel="noopener noreferrer"
        >
          <i className="fa-brands fa-github" aria-hidden="true" /> View source
        </a>
        <a
          className="btn btn-discord"
          href="https://discord.gg/R3dJ7hpUXX"
          target="_blank"
          rel="noopener noreferrer"
        >
          <i className="fa-brands fa-discord" aria-hidden="true" /> Join the Discord
        </a>
      </div>

      <div className="pill-strip">
        {PILLS.map((pill) => (
          <span className="pill" key={pill}>
            {pill}
          </span>
        ))}
      </div>
    </section>
  );
}
