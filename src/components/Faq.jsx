import { FAQ } from "../data/content";
import Reveal from "./Reveal";
import SectionHead from "./SectionHead";

export default function Faq() {
  return (
    <Reveal id="faq" className="section">
      <SectionHead eyebrow="Questions" title="Frequently asked" />

      <div className="faq">
        {FAQ.map((entry, i) => (
          <details className="qa glass" key={entry.q} open={i === 0}>
            <summary>
              {entry.q} <span className="chev">▾</span>
            </summary>
            <div className="a">{entry.a}</div>
          </details>
        ))}
      </div>
    </Reveal>
  );
}
