import { SYNC } from "../data/content";
import Reveal from "./Reveal";
import SectionHead from "./SectionHead";

export default function Sync() {
  return (
    <Reveal id="sync" className="section">
      <SectionHead eyebrow="Cloud sync" title="Sign in once, pick up anywhere">
        An account keeps the parts of Plutonium you would miss on another device. Guests can use
        everything else without one.
      </SectionHead>

      <div className="sync-grid">
        {SYNC.map((item) => (
          <div className="sync-item" key={item.label}>
            <i className={`fa-solid ${item.icon}`} aria-hidden="true" />
            <span>{item.label}</span>
            <i className="fa-solid fa-check synced" aria-hidden="true" />
          </div>
        ))}
      </div>

      <div className="note glass">
        <i className="fa-solid fa-circle-info" aria-hidden="true" />
        <p>
          <strong>Clips are the exception.</strong> They live on the instance you recorded them on
          rather than in the cloud, so download the ones you want to keep.
        </p>
      </div>
    </Reveal>
  );
}
