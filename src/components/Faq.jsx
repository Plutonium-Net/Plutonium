import { FAQ } from "../data/content";
import Glass from "./Glass";
import Reveal from "./Reveal";
import SectionHead from "./SectionHead";

export default function Faq() {
  return (
    <Reveal id="faq" className="section">
      <SectionHead eyebrow="Questions" title="Frequently asked" />

      <div className="faq">
        {FAQ.map((entry, i) => (
          <Glass radius={16} key={entry.q}>
            <details className="qa" open={i === 0}>
              <summary>
                {entry.q} <span className="chev">▾</span>
              </summary>
              <div className="a">{entry.a}</div>
            </details>
          </Glass>
        ))}
      </div>
    </Reveal>
  );
}
