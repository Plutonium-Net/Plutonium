import { engineLabel } from '@/lib/net/engines'

const DISCORD = 'https://discord.gg/R3dJ7hpUXX'

const TEAM = [
  {
    name: 'Crafted',
    role: 'Co-Owner & Project Creator',
    avatar: '/img/about-images/crafted.png',
    links: [{ label: 'GitHub', href: 'https://github.com/craf1ed' }],
  },
  {
    name: 'Mizzery',
    role: 'Co-Owner & Community Manager',
    avatar: '/img/about-images/mizzery.png',
    links: [
      { label: 'Portfolio', href: 'https://xxmizzeryxx.github.io/mizzery.github.io' },
      { label: 'GitHub', href: 'https://github.com/xXmizzeryXx' },
    ],
  },
]

const TECHNOLOGY = [
  { name: engineLabel('core'), sub: 'Browsing technology' },
  { name: `${engineLabel('runtime')} and V2`, sub: 'Browsing technology' },
  { name: engineLabel('remote'), sub: 'Browsing technology' },
  { name: 'Cloudflare', sub: 'Site hosting and DDoS protection' },
  { name: 'GitHub', sub: 'File hosting' },
]

const THANKS = [
  { name: 'Titanium Network', sub: 'Scramjet V1 and UV source code' },
  { name: 'Our Community', sub: 'Thank you for feedback and support' },
  { name: 'Render', sub: 'Hosting free relay servers' },
]

function List({ items }: { items: { name: string; sub: string }[] }) {
  return (
    <ul className="settings-page__list">
      {items.map((item) => (
        <li className="settings-page__list-row" key={item.name}>
          <span className="settings-page__list-name">{item.name}</span>
          <span className="settings-page__list-sub">{item.sub}</span>
        </li>
      ))}
    </ul>
  )
}

/* pluto://settings credits: who builds Plutonium and what it stands on. */
export default function Credits() {
  return (
    <div className="settings-page__account">
      <div className="settings-page__grid">
        <section className="settings-page__row settings-page__row--wide">
          <h2 className="settings-page__row-title">about plutonium</h2>
          <p className="settings-page__lede">
            Plutonium Network is a web platform providing access to games, applications, AI services, virtual machines, and
            more, all directly through your browser.
          </p>
          <p className="settings-page__lede">
            This platform is also meant for internet freedom. With the on-going, rising censorship in this world. From
            GoGuardian on a school Chromebook to Europe&rsquo;s Digital Services Act, this site will help you evade that.
          </p>
        </section>

        <section className="settings-page__row settings-page__row--wide">
          <h2 className="settings-page__row-title">creators &amp; team</h2>
          <p className="settings-page__row-desc">the people who run Plutonium Network.</p>
          <ul className="settings-page__list settings-page__list--team">
            {TEAM.map((member) => (
              <li className="settings-page__list-row settings-page__list-row--member" key={member.name}>
                <img className="settings-page__member-avatar" src={member.avatar} alt="" draggable={false} />
                <span className="settings-page__member-copy">
                  <span className="settings-page__list-name">{member.name}</span>
                  <span className="settings-page__list-sub">{member.role}</span>
                </span>
                <span className="settings-page__member-links">
                  {member.links.map((link) => (
                    <a
                      key={link.label}
                      className="settings-page__action settings-page__action--ghost"
                      href={link.href}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {link.label}
                    </a>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="settings-page__row">
          <h2 className="settings-page__row-title">technology</h2>
          <p className="settings-page__row-desc">the services Pluto runs on.</p>
          <List items={TECHNOLOGY} />
        </section>

        <section className="settings-page__row">
          <h2 className="settings-page__row-title">special thanks</h2>
          <p className="settings-page__row-desc">the projects and people that help.</p>
          <List items={THANKS} />
        </section>

        <section className="settings-page__row settings-page__row--wide">
          <h2 className="settings-page__row-title">license</h2>
          <p className="settings-page__row-desc">the terms this build ships under.</p>
          <ul className="settings-page__list">
            <li className="settings-page__list-row">
              <span className="settings-page__list-name">Plutonium License (PL) 1.0.0</span>
              <span className="settings-page__list-sub">© 2026 Plutonium Network. All rights reserved.</span>
            </li>
          </ul>
        </section>

        <section className="settings-page__row settings-page__row--wide">
          <h2 className="settings-page__row-title">reach us</h2>
          <p className="settings-page__row-desc">questions, suggestions or a report.</p>
          <div className="settings-page__control settings-page__links">
            <a
              className="settings-page__action settings-page__action--ghost"
              href={DISCORD}
              target="_blank"
              rel="noopener noreferrer"
            >
              Discord
            </a>
          </div>
          <p className="settings-page__row-desc">Have questions or suggestions? Find us on Discord.</p>
        </section>
      </div>
    </div>
  )
}
