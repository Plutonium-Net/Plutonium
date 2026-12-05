import { SYNC } from "../data/content";
import Icon from "./Icon";
import Glass from "./Glass";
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
          <Glass className="sync-glass" radius={15} refraction={false} key={item.label}>
            <div className="sync-item">
              <Icon name={item.icon} />
              <span>{item.label}</span>
              <Icon name="check" className="synced" />
            </div>
          </Glass>
        ))}
      </div>

      <Glass className="note" radius={18}>
        <Icon name="info" />
        <p>
          <strong>Clips are the exception.</strong> They live on the instance you recorded them on
          rather than in the cloud, so download the ones you want to keep.
        </p>
      </Glass>
    </Reveal>
  );
}
