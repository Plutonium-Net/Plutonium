import { ENGINES, REGIONS } from "../data/content";
import Icon from "./Icon";
import Glass from "./Glass";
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
          <Glass className="engine" radius={24} key={engine.name}>
            <div className="engine-top">
              <span className="feature-icon glass-surface glass-surface--fallback">
                <Icon name={engine.icon} />
              </span>
              <span
                className={`engine-tag glass-surface glass-surface--fallback${
                  engine.tag === "Ours" ? " ours" : ""
                }`}
              >
                {engine.tag}
              </span>
            </div>
            <h3>{engine.name}</h3>
            <p>{engine.text}</p>
          </Glass>
        ))}
      </div>

      <Glass className="regions" radius={20}>
        <div>
          <strong>Servers where you are</strong>
          <p>Route through the nearest region, then switch from the search picker inside the proxy.</p>
        </div>
        <div className="regions-list">
          {REGIONS.map((region) => (
            <span className="region glass-surface glass-surface--fallback" key={region}>
              <Icon name="pin" />
              {region}
            </span>
          ))}
        </div>
      </Glass>
    </Reveal>
  );
}
