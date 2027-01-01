import { useMemo, useState } from 'react'
import Icon from '@/ui/icon'
import Switch from '@/ui/switch'
import LegacyExtensions from '@/features/components/settings-page/extensions'
import LegacyAds from '@/features/components/settings-page/ads'
import LegacyCloaking from '@/features/components/settings-page/cloaking'
import LegacyFeedback from '@/features/components/settings-page/feedback'
import '@/features/components/settings-page/settings-page.css'
import { LEGAL_DOCS, legalDoc, type LegalSection as LegalId } from '@/lib/legal'
import { renderMarkdown } from '@/features/lib/markdown'
import { engineLabel } from '@/lib/net/engines'
import { setUiPref, useUiPrefs } from '@/lib/ui-prefs'

export function EcoSection() {
  const prefs = useUiPrefs()
  return (
    <>
      <div className="settings__header">
        <h1>Eco mode</h1>
        <p>Quiet the effects that cost power, one switch at a time.</p>
      </div>
      <section className="settings-card glass">
        <h2 className="settings-card__title">Power-saving effects</h2>
        <p className="settings-card__desc">Eco mode turns off blur and transparency, freezes the wallpaper drift and makes motion instant.</p>
        <div className="setting-row">
          <div>
            <div className="setting-row__title">Eco mode</div>
            <div className="setting-row__desc">Solid surfaces, still wallpaper and no transitions.</div>
          </div>
          <div className="setting-row__control">
            <span className="setting-row__value">{prefs.eco ? 'On' : 'Off'}</span>
            <Switch label="Eco mode" checked={prefs.eco} onChange={(next) => setUiPref('eco', next)} />
          </div>
        </div>
      </section>
    </>
  )
}

export function ExtensionsSection() {
  return (
    <>
      <div className="settings__header">
        <h1>Extensions</h1>
        <p>Chrome extensions in proxied pages, through Sapphire.</p>
      </div>
      <div className="settings-page legacy-settings">
        <LegacyExtensions />
      </div>
    </>
  )
}

export function AdsSection() {
  return (
    <>
      <div className="settings__header">
        <h1>Ads</h1>
        <p>Ad screens and the admin unlock.</p>
      </div>
      <div className="settings-page legacy-settings">
        <LegacyAds />
      </div>
    </>
  )
}

export function CloakingSection() {
  return (
    <>
      <div className="settings__header">
        <h1>Cloaking</h1>
        <p>Tab disguise: title, favicon and cover.</p>
      </div>
      <div className="settings-page legacy-settings">
        <LegacyCloaking />
      </div>
    </>
  )
}

const DISCORD = 'https://discord.gg/R3dJ7hpUXX'

const CREDITS_TEAM = [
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
      { label: 'Portfolio', href: 'https://mizzery.xyz' },
      { label: 'GitHub', href: 'https://github.com/xXmizzeryXx' },
    ],
  },
]

export function CreditsSection() {
  const technology = [
    { icon: 'public', title: engineLabel('core'), text: 'Browsing technology' },
    { icon: 'bolt', title: `${engineLabel('runtime')} and V2`, text: 'Browsing technology' },
    { icon: 'desktop_windows', title: engineLabel('remote'), text: 'Browsing technology' },
    { icon: 'cloud', title: 'Cloudflare', text: 'Site hosting and DDoS protection' },
    { icon: 'code', title: 'GitHub', text: 'File hosting' },
  ]
  const thanks = [
    { icon: 'auto_awesome', title: 'Mercury Workshop', text: 'Scramjet V1 source code' },
    { icon: 'code', title: 'TitaniumNetwork', text: 'UV source code' },
    { icon: 'smart_toy', title: 'Freebuff', text: 'AI code and help' },
    { icon: 'favorite', title: 'Our Community', text: 'Thank you for feedback and support' },
    { icon: 'dns', title: 'Render', text: 'Hosting free relay servers' },
  ]
  const list = (items: { icon: string; title: string; text: string }[]) => (
    <div className="credits-list">
      {items.map((item) => (
        <div key={item.title} className="credit-row">
          <Icon name={item.icon} />
          <div>
            <strong>{item.title}</strong>: {item.text}
          </div>
        </div>
      ))}
    </div>
  )
  return (
    <>
      <div className="settings__header">
        <h1>Credits</h1>
        <p>Who and what makes Plutonium.</p>
      </div>

      <section className="settings-card glass">
        <h2 className="settings-card__title">About Plutonium</h2>
        <p className="settings-card__desc">
          Plutonium Network is a web platform providing access to games, applications, AI services, virtual machines,
          and more, all directly through your browser.
        </p>
        <p className="settings-card__desc">
          This platform is also meant for internet freedom. With the on-going, rising censorship in this world. From
          GoGuardian on a school Chromebook to Europe&rsquo;s Digital Services Act, this site will help you evade that.
        </p>
      </section>

      <section className="settings-card glass">
        <h2 className="settings-card__title">Creators &amp; team</h2>
        <p className="settings-card__desc">The people who run Plutonium Network.</p>
        <div className="credits-list">
          {CREDITS_TEAM.map((member) => (
            <div key={member.name} className="credit-row credit-row--member">
              <img className="credit-row__avatar" src={member.avatar} alt="" draggable={false} />
              <div className="credit-row__text">
                <strong>{member.name}</strong>
                <span className="credit-row__sub">{member.role}</span>
              </div>
              <div className="credit-row__links">
                {member.links.map((link) => (
                  <a
                    key={link.label}
                    className="credit-row__link"
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {link.label}
                  </a>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="settings-card glass">
        <h2 className="settings-card__title">Technology</h2>
        <p className="settings-card__desc">The services Pluto runs on.</p>
        {list(technology)}
      </section>

      <section className="settings-card glass">
        <h2 className="settings-card__title">Special thanks</h2>
        <p className="settings-card__desc">The projects and people that help.</p>
        {list(thanks)}
      </section>

      <section className="settings-card glass">
        <h2 className="settings-card__title">License</h2>
        <p className="settings-card__desc">The terms this build ships under.</p>
        <div className="credits-list">
          <div className="credit-row">
            <Icon name="gavel" />
            <div>
              <strong>Plutonium License (PL) 1.0.0</strong>: © 2026 Plutonium Network. All rights reserved.
            </div>
          </div>
        </div>
      </section>

      <section className="settings-card glass">
        <h2 className="settings-card__title">Reach us</h2>
        <p className="settings-card__desc">Questions, suggestions or a report.</p>
        <div className="credits-list">
          <div className="credit-row credit-row--member">
            <Icon name="forum" />
            <div className="credit-row__text">
              <strong>Discord</strong>
              <span className="credit-row__sub">Have questions or suggestions? Find us on Discord.</span>
            </div>
            <div className="credit-row__links">
              <a className="credit-row__link" href={DISCORD} target="_blank" rel="noopener noreferrer">
                Join Discord
              </a>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}

export function LegalSection() {
  const [active, setActive] = useState<LegalId>('terms')
  const doc = legalDoc(active)
  const html = useMemo(() => renderMarkdown(doc.markdown), [doc.markdown])
  return (
    <>
      <div className="settings__header">
        <h1>Legal</h1>
        <p>Terms of Service and Privacy Policy.</p>
      </div>
      <section className="settings-card glass">
        <div className="legal-tabs">
          {LEGAL_DOCS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`legal-tab${active === item.id ? ' is-active' : ''}`}
              onClick={() => setActive(item.id)}
            >
              {item.title}
            </button>
          ))}
        </div>
        <div
          className="legal-text legal-md"
          dangerouslySetInnerHTML={{ __html: html }}
          onClick={(event) => {
            /* Links to the other document switch the tab instead of jumping. */
            const link = (event.target as HTMLElement).closest('a')
            const href = link?.getAttribute('href')
            if (href === '#privacy' || href === '#terms') {
              event.preventDefault()
              setActive(href.slice(1) as LegalId)
            }
          }}
        />
      </section>
    </>
  )
}

export function FeedbackSection() {
  return (
    <>
      <div className="settings__header">
        <h1>Feedback</h1>
        <p>Report a bug or request a feature. Reports go straight to the Plutonium team.</p>
      </div>
      <div className="settings-page legacy-settings">
        <LegacyFeedback
          onOpenPrivacy={() =>
            window.dispatchEvent(new CustomEvent('plu:navigate', { detail: 'pluto://settings?section=legal' }))
          }
        />
      </div>
    </>
  )
}
