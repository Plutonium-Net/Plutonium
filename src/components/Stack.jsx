import { CREDITS } from "../data/content";
import LogoLoop from "./reactbits/LogoLoop";
import Reveal from "./Reveal";
import SectionHead from "./SectionHead";

function iconClass(icon) {
  return icon.startsWith("fa-brands") ? icon : `fa-solid ${icon}`;
}

const LOGOS = CREDITS.map((credit) => ({
  node: <i className={iconClass(credit.icon)} aria-hidden="true" />,
  title: credit.name,
  ariaLabel: `${credit.name} — ${credit.label}`,
}));

export default function Stack() {
  return (
    <Reveal id="stack" className="section">
      <SectionHead eyebrow="Powered by" title="Technology and thanks">
        Plutonium stands on a lot of other people's work, plus a few pieces of its own.
      </SectionHead>

      <div className="stack-loop">
        <LogoLoop
          logos={LOGOS}
          speed={52}
          logoHeight={34}
          gap={58}
          labels="below"
          muted={0.35}
          scaleOnHover
          draggable={false}
          fadeOutWidth={0.14}
          ariaLabel="Technology Plutonium is built on"
        />
      </div>
    </Reveal>
  );
}
