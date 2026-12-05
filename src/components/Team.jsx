import { useState } from "react";
import { TEAM } from "../data/content";
import Icon from "./Icon";
import Glass from "./Glass";
import Reveal from "./Reveal";
import SectionHead from "./SectionHead";

function Avatar({ member }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span className="avatar avatar-fallback" aria-hidden="true">
        <Icon name={member.icon} />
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
          <Glass className="member" radius={22} key={member.name}>
            <Avatar member={member} />
            <div>
              <div className="m-name">{member.name}</div>
              <div className="m-role">{member.role}</div>
              <div className="m-links">
                {member.links.map((link) => (
                  <a
                    className="m-link glass-surface glass-surface--fallback"
                    key={link.href}
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {link.label}
                  </a>
                ))}
              </div>
            </div>
          </Glass>
        ))}
      </div>
    </Reveal>
  );
}
