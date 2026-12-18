import { useEffect, useRef, useState, type ReactNode } from 'react'
import AccountSettings from '@/components/account-center/account-settings'
import Ads from '@/components/settings-page/ads'
import Cloaking from '@/components/settings-page/cloaking'
import Credits from '@/components/settings-page/credits'
import EcoMode from '@/components/settings-page/eco-mode'
import Extensions from '@/components/settings-page/extensions'
import Feedback from '@/components/settings-page/feedback'
import GlobalServers from '@/components/settings-page/global-servers'
import Legal from '@/components/settings-page/legal'
import ProxyEngine from '@/components/settings-page/proxy-engine'
import { useAccount } from '@/hooks/use-account'
import './settings-page.css'

/*
 * pluto://settings. The shell: the settings search bar on top, the section rail
 * on the left and the option area on the right.
 */

type Section = { id: string; label: string; icon: ReactNode }

const ICONS = {
  account: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="10" r="2.8" />
      <path d="M6.8 18.4a6.4 6.4 0 0 1 10.4 0" />
    </>
  ),
  server: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.2 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.2-3.6-8.5S9.6 5.8 12 3.5Z" />
    </>
  ),
  proxy: (
    <>
      <path d="M9 3.5v4M15 3.5v4" />
      <path d="M7 7.5h10v3.2a5 5 0 0 1-10 0Z" />
      <path d="M12 15.7v4.8" />
    </>
  ),
  extensions: (
    <path d="M9 4.5a1.9 1.9 0 1 1 3.8 0h3.4a1.3 1.3 0 0 1 1.3 1.3v3.4a1.9 1.9 0 1 0 0 3.8v3.4a1.3 1.3 0 0 1-1.3 1.3h-3.4a1.9 1.9 0 1 0-3.8 0H5.6a1.3 1.3 0 0 1-1.3-1.3v-3.4a1.9 1.9 0 1 0 0-3.8V5.8a1.3 1.3 0 0 1 1.3-1.3H9Z" />
  ),
  eco: (
    <>
      <path d="M4.8 19.2C3.2 14.6 6 6.6 19.6 4.4c1 11-5.2 15.2-11.6 14.9Z" />
      <path d="M4.8 19.2c2.4-5.2 5.8-8.6 10.6-11" />
    </>
  ),
  ads: (
    <>
      <path d="M4 10.5v3A1.5 1.5 0 0 0 5.5 15H8l5 3V6l-5 3H5.5A1.5 1.5 0 0 0 4 10.5Z" />
      <path d="M16 9a4 4 0 0 1 0 6" />
      <path d="M18.5 6.5a7.5 7.5 0 0 1 0 11" />
    </>
  ),
  cloaking: (
    <>
      <path d="M3.5 3.5l17 17" />
      <path d="M10 5.3A8.6 8.6 0 0 1 12 5c5 0 8.5 4 8.5 7 0 1-.4 2-1.1 3" />
      <path d="M6.2 7.4A10.6 10.6 0 0 0 3.5 12c0 3 3.5 7 8.5 7a9.4 9.4 0 0 0 4.2-1" />
      <path d="M10.2 10.2a2.5 2.5 0 0 0 3.5 3.5" />
    </>
  ),
  credits: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v6" />
      <circle cx="12" cy="7.9" r="0.9" />
    </>
  ),
  legal: (
    <>
      <path d="M6 3.5h8.5L19 8v12.5H6z" />
      <path d="M14 3.5V8h4.5" />
      <path d="M9 12.5h6M9 16h4" />
    </>
  ),
  feedback: (
    <>
      <path d="M20 15a2 2 0 0 1-2 2H8l-4 3V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z" />
      <path d="M8 9h8M8 12.5h5" />
    </>
  ),
} satisfies Record<string, ReactNode>

const SECTIONS: Section[] = [
  { id: 'server', label: 'global server config', icon: ICONS.server },
  { id: 'proxy', label: 'proxy engine', icon: ICONS.proxy },
  { id: 'extensions', label: 'extensions', icon: ICONS.extensions },
  { id: 'eco', label: 'eco mode', icon: ICONS.eco },
  { id: 'ads', label: 'ads', icon: ICONS.ads },
  { id: 'cloaking', label: 'cloaking', icon: ICONS.cloaking },
]

const OTHER: Section[] = [
  { id: 'credits', label: 'credits', icon: ICONS.credits },
  { id: 'legal', label: 'legal', icon: ICONS.legal },
  { id: 'feedback', label: 'feedback', icon: ICONS.feedback },
]

function NavItem({
  label,
  icon,
  active,
  onSelect,
}: {
  label: string
  icon: ReactNode
  active: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      className={`settings-page__link${active ? ' is-active' : ''}`}
      onClick={onSelect}
      aria-current={active ? 'page' : undefined}
    >
      <svg className="settings-page__link-icon" viewBox="0 0 24 24" aria-hidden="true">
        {icon}
      </svg>
      <span className="settings-page__link-text">{label}</span>
    </button>
  )
}

export default function SettingsPage({ initialSection = '' }: { initialSection?: string }) {
  const { user } = useAccount()
  const validSection = (id: string) => SECTIONS.some((section) => section.id === id) || OTHER.some((section) => section.id === id) || id === 'account'
  const [active, setActive] = useState(() => (validSection(initialSection) ? initialSection : 'server'))
  const picked = useRef(validSection(initialSection))

  // A settings command can open a specific section. Otherwise open on the
  // account section when someone is signed in, unless the visitor already
  // picked a section.
  useEffect(() => {
    if (validSection(initialSection)) {
      picked.current = true
      setActive(initialSection)
      return
    }
    if (user && !picked.current) setActive('account')
    if (!user && !picked.current) setActive('server')
  }, [user, initialSection])

  function select(id: string) {
    picked.current = true
    setActive(id)
  }

  return (
    <section className="settings-page" aria-label="Settings">
      <div className="settings-page__inner">
        <div className="settings-page__searchwrap">
          <label className="settings-page__search">
            <svg className="settings-page__search-icon" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4 4" />
            </svg>
            <input className="settings-page__search-input" type="search" placeholder="search settings…" />
          </label>
        </div>

        <div className="settings-page__body">
          <nav className="settings-page__nav" aria-label="Settings sections">
            <div className="settings-page__group">
              <span className="settings-page__group-label">settings</span>
              {user && (
                <NavItem
                  label="account"
                  icon={ICONS.account}
                  active={active === 'account'}
                  onSelect={() => select('account')}
                />
              )}
              {SECTIONS.map((section) => (
                <NavItem
                  key={section.id}
                  label={section.label}
                  icon={section.icon}
                  active={active === section.id}
                  onSelect={() => select(section.id)}
                />
              ))}
            </div>

            <div className="settings-page__rule" aria-hidden="true" />

            <div className="settings-page__group">
              <span className="settings-page__group-label">other</span>
              {OTHER.map((section) => (
                <NavItem
                  key={section.id}
                  label={section.label}
                  icon={section.icon}
                  active={active === section.id}
                  onSelect={() => select(section.id)}
                />
              ))}
            </div>
          </nav>

          <div className="settings-page__main" role="region" aria-label="Settings options">
            {active === 'account' && <AccountSettings />}
            {active === 'proxy' && <ProxyEngine />}
            {active === 'server' && <GlobalServers />}
            {active === 'extensions' && <Extensions />}
            {active === 'eco' && <EcoMode />}
            {active === 'ads' && <Ads />}
            {active === 'cloaking' && <Cloaking />}
            {active === 'credits' && <Credits />}
            {active === 'legal' && <Legal />}
            {active === 'feedback' && <Feedback onOpenPrivacy={() => select('legal')} />}
          </div>
        </div>
      </div>
    </section>
  )
}
