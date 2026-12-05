import { useState } from "react";
import { TEAM } from "../data/content";
import Reveal from "./Reveal";
import SectionHead from "./SectionHead";

function Avatar({ member }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span className="avatar avatar-fallback" aria-hidden="true">
        <i className={`fa-solid ${member.icon}`} />
      </span>
    );
  }

  return (
    <img
      className="avatar"
      src={member.avatar}
      alt={member.name}
      onError={() => setFailed(true)}
    />
  );
}

export default function Team() {
  return (
    <Reveal id="team" className="section">
      <SectionHead eyebrow="Who we are" title="The people behind it" />

      <div className="team">
        {TEAM.map((member) => (
          <article className="member glass" key={member.name}>
            <Avatar member={member} />
            <div>
              <div className="m-name">{member.name}</div>
              <div className="m-role">{member.role}</div>
              <div className="m-links">
                {member.links.map((link) => (
                  <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer">
                    {link.label}
                  </a>
                ))}
              </div>
            </div>
          </article>
        ))}
      </div>
    </Reveal>
  );
}
