import { useState } from "react";
import { CATEGORIES, FEATURES } from "../data/content";
import MagicBento from "./reactbits/MagicBento";
import Reveal from "./Reveal";
import SectionHead from "./SectionHead";

const TINT = {
  "--mb-surface": "linear-gradient(168deg, rgba(24, 22, 32, 0.92) 0%, rgba(9, 9, 15, 0.96) 100%)",
  "--mb-shadow": "0 26px 54px -34px rgba(0, 0, 0, 0.95), inset 0 1px 0 rgba(255, 255, 255, 0.04)",
  "--mb-ink": "#f5f5f8",
  "--mb-muted": "rgba(236, 236, 244, 0.64)",
  "--mb-edge": "rgba(255, 255, 255, 0.08)",
  "--mb-highlight": "rgba(255, 255, 255, 0.06)",
  "--mb-tile": "linear-gradient(180deg, rgba(255, 255, 255, 0.09), rgba(255, 255, 255, 0.025))",
  "--mb-line": "rgba(255, 255, 255, 0.1)",
};

export default function Features({ theme }) {
  const [active, setActive] = useState("All");
  const shown = active === "All" ? FEATURES : FEATURES.filter((f) => f.category === active);

  const items = shown.map((feature, index) => ({
    id: feature.title,
    title: feature.title,
    colSpan: active === "All" && index === 0 ? 2 : 1,
    content: (
      <div className="bento-card">
        <div className="bento-top">
          <span className="bento-icon">
            <i className={`fa-solid ${feature.icon}`} aria-hidden="true" />
          </span>
          <span className="bento-cat">{feature.category}</span>
        </div>
        <h3>{feature.title}</h3>
        <p>{feature.short}</p>
        <div className="bento-tags">
          {feature.tags.map((tag) => (
            <span key={tag}>{tag}</span>
          ))}
        </div>
      </div>
    ),
  }));

  return (
    <Reveal id="features" className="section">
      <SectionHead eyebrow="Everything in one window" title="What Plutonium actually does">
        Not a link list. Plutonium is a browser shell with its own games, proxy engines, streamed
        desktops and tools around them.
      </SectionHead>

      <div className="filters" role="group" aria-label="Filter features">
        {CATEGORIES.map((category) => (
          <button
            key={category}
            type="button"
            aria-pressed={active === category}
            onClick={() => setActive(category)}
          >
            {category}
          </button>
        ))}
      </div>

      <div className="features-bento">
        <MagicBento
          items={items}
          columns={3}
          rowHeight={218}
          gap={14}
          radius={22}
          glowColor={theme.rgb}
          enableBorderGlow
          enableSpotlight
          spotlightRadius={340}
          enableStars
          particleCount={18}
          enableTilt
          enableMagnetism
          clickEffect
          textAutoHide={false}
          style={TINT}
        />
      </div>
    </Reveal>
  );
}
