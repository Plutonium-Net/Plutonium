import { useState } from "react";
import { CATEGORIES, FEATURES } from "../data/content";
import Glass from "./Glass";
import Icon from "./Icon";
import MagicBento from "./reactbits/MagicBento";
import Reveal from "./Reveal";
import SectionHead from "./SectionHead";

const TINT = {
  "--mb-surface": "none",
  "--mb-shadow": "none",
  "--mb-ink": "#f5f5f8",
  "--mb-muted": "rgba(236, 236, 244, 0.64)",
  "--mb-edge": "rgba(255, 255, 255, 0.08)",
  "--mb-highlight": "rgba(255, 255, 255, 0.06)",
  "--mb-tile": "linear-gradient(180deg, rgba(255, 255, 255, 0.14), rgba(255, 255, 255, 0.04))",
  "--mb-line": "rgba(255, 255, 255, 0.1)",
};

// The grid is four columns wide, so a tile is a quarter (1), a half (2) or a
// square (4). The bigger the tile, the more central the feature is: the three
// largest go to the browser shell, the proxy and games.
const SIZES = {
  1: { colSpan: 1, rowSpan: 1 },
  2: { colSpan: 2, rowSpan: 1 },
  3: { colSpan: 3, rowSpan: 1 },
  4: { colSpan: 2, rowSpan: 2 },
};

// Typography steps so each tile is filled edge to edge by its description.
const SIZE_CLASS = { 1: "quarter", 2: "half", 3: "half", 4: "square" };

export default function Features({ theme }) {
  const [active, setActive] = useState("All");
  const shown = active === "All" ? FEATURES : FEATURES.filter((f) => f.category === active);

  const items = shown.map((feature) => ({
    id: feature.title,
    title: feature.title,
    ...(SIZES[feature.size] ?? SIZES[1]),
    content: (
      <div className={`bento-card bento-card--${SIZE_CLASS[feature.size] ?? "quarter"}`}>
        <div className="bento-top">
          <span className="bento-icon">
            <Icon name={feature.icon} />
          </span>
          <span className="bento-cat">{feature.category}</span>
        </div>
        <h3>{feature.title}</h3>
        <p>{feature.text}</p>
        <div className="bento-tags">
          {feature.tags.map((tag) => (
            <span className="glass-surface glass-surface--fallback" key={tag}>
              {tag}
            </span>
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
          <Glass className="filter-glass" radius={999} width="auto" refraction={false} key={category}>
            <button
              type="button"
              aria-pressed={active === category}
              onClick={() => setActive(category)}
            >
              {category}
            </button>
          </Glass>
        ))}
      </div>

      <div className="features-bento">
        <MagicBento
          items={items}
          columns={4}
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
