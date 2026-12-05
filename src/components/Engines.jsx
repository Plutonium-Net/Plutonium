import { ENGINES, REGIONS } from "../data/content";
import Reveal from "./Reveal";
import SectionHead from "./SectionHead";

export default function Engines() {
  return (
    <Reveal id="proxy" className="section">
      <SectionHead eyebrow="The proxy" title="Three engines, three continents">
        Proxy work is not one problem, so Plutonium ships more than one answer. Pick an engine, pick
        a server, and if a page still fights back, hand it to a virtual machine.
      </SectionHead>

      <div className="engines">
        {ENGINES.map((engine) => (
          <article className="engine glass" key={engine.name}>
            <div className="engine-top">
              <span className="feature-icon">
                <i className={`fa-solid ${engine.icon}`} aria-hidden="true" />
              </span>
              <span className={`engine-tag${engine.tag === "Ours" ? " ours" : ""}`}>{engine.tag}</span>
            </div>
            <h3>{engine.name}</h3>
            <p>{engine.text}</p>
          </article>
        ))}
      </div>

      <div className="regions glass">
        <div>
          <strong>Servers where you are</strong>
          <p>Route through the nearest region, then switch from the search picker inside the proxy.</p>
        </div>
        <div className="regions-list">
          {REGIONS.map((region) => (
            <span className="region" key={region}>
              <i className="fa-solid fa-location-dot" aria-hidden="true" />
              {region}
            </span>
          ))}
        </div>
      </div>
    </Reveal>
  );
}
