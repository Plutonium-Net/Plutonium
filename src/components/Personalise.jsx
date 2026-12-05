import { LOOKS } from "../data/content";
import Reveal from "./Reveal";
import SectionHead from "./SectionHead";

const PERF = [
  "Drop heavy background effects in one switch",
  "Keep the interface readable on low-end machines",
  "Turn the extras back on when you want them",
];

export default function Personalise() {
  return (
    <Reveal className="section">
      <SectionHead eyebrow="Make it yours" title="Looks good, runs light">
        The shell is yours to arrange: theme it, cloak it, and take the visual weight down when the
        hardware asks.
      </SectionHead>

      <div className="split">
        <article className="panel glass">
          <span className="feature-icon">
            <i className="fa-solid fa-palette" aria-hidden="true" />
          </span>
          <h3>Customise</h3>
          <p>
            Switch themes, wallpapers and accent colours without leaving the tab. The same account
            carries the look to every device you sign in on.
          </p>
          <ul className="checklist">
            {LOOKS.map((item) => (
              <li key={item}>
                <i className="fa-solid fa-check" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </article>

        <article className="panel glass">
          <span className="feature-icon">
            <i className="fa-solid fa-gauge-high" aria-hidden="true" />
          </span>
          <h3>Performance mode</h3>
          <p>
            A panel of switches for the heavier parts of the interface. Use it on an old laptop, a
            school machine, or any time you would rather spend the frame budget on the game.
          </p>
          <ul className="checklist">
            {PERF.map((item) => (
              <li key={item}>
                <i className="fa-solid fa-check" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </article>
      </div>
    </Reveal>
  );
}
