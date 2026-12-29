import { useEffect, useState } from 'react'
import Icon from '@/ui/icon'
import AppearanceSection from './settings/appearance-section'
import AccountSection from './settings/account-section'
import { GlobalServersSection, ProxyEngineSection } from './settings/network-sections'
import FriendsPermissionsSection from './settings/friends-permissions-section'
import {
  AdsSection,
  CloakingSection,
  CreditsSection,
  EcoSection,
  ExtensionsSection,
  FeedbackSection,
  LegalSection,
} from './settings/misc-sections'

type SectionId =
  | 'appearance'
  | 'account'
  | 'server'
  | 'proxy'
  | 'extensions'
  | 'friends'
  | 'eco'
  | 'ads'
  | 'cloaking'
  | 'credits'
  | 'legal'
  | 'feedback'

type SectionDef = { id: SectionId; label: string; icon: string; group: 'system' | 'about' }

const SECTIONS: SectionDef[] = [
  { id: 'appearance', label: 'appearance', icon: 'palette', group: 'system' },
  { id: 'account', label: 'account', icon: 'person', group: 'system' },
  { id: 'server', label: 'global server config', icon: 'public', group: 'system' },
  { id: 'proxy', label: 'proxy engine', icon: 'travel_explore', group: 'system' },
  { id: 'extensions', label: 'extensions', icon: 'extension', group: 'system' },
  { id: 'friends', label: 'friends permissions', icon: 'security', group: 'system' },
  { id: 'eco', label: 'eco mode', icon: 'eco', group: 'system' },
  { id: 'ads', label: 'ads', icon: 'ads_click', group: 'system' },
  { id: 'cloaking', label: 'cloaking', icon: 'visibility_off', group: 'system' },
  { id: 'credits', label: 'credits', icon: 'info', group: 'about' },
  { id: 'legal', label: 'legal', icon: 'gavel', group: 'about' },
  { id: 'feedback', label: 'feedback', icon: 'chat_bubble', group: 'about' },
]

function isValid(id: string): id is SectionId {
  return SECTIONS.some((section) => section.id === id)
}

export default function SettingsPage({ initialSection = '' }: { initialSection?: string }) {
  const [active, setActive] = useState<SectionId>(() => (isValid(initialSection) ? initialSection : 'appearance'))
  const [filter, setFilter] = useState('')

  useEffect(() => {
    if (isValid(initialSection)) setActive(initialSection)
  }, [initialSection])

  const needle = filter.trim().toLowerCase()
  const visible = needle ? SECTIONS.filter((section) => section.label.includes(needle)) : SECTIONS
  const system = visible.filter((section) => section.group === 'system')
  const about = visible.filter((section) => section.group === 'about')

  function renderSection() {
    if (active === 'appearance') return <AppearanceSection />
    if (active === 'account') return <AccountSection />
    if (active === 'server') return <GlobalServersSection />
    if (active === 'proxy') return <ProxyEngineSection />
    if (active === 'extensions') return <ExtensionsSection />
    if (active === 'friends') return <FriendsPermissionsSection />
    if (active === 'eco') return <EcoSection />
    if (active === 'ads') return <AdsSection />
    if (active === 'cloaking') return <CloakingSection />
    if (active === 'credits') return <CreditsSection />
    if (active === 'legal') return <LegalSection />
    return <FeedbackSection />
  }

  return (
    <div className="settings">
      <aside className="settings__side glass">
        <label className="field">
          <Icon name="search" />
          <input
            type="search"
            placeholder="search settings…"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            aria-label="Search settings"
          />
        </label>
        <nav className="settings__nav" aria-label="Settings sections">
          {system.length > 0 && (
            <>
              <span className="settings__nav-label">system</span>
              {system.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  className={`settings__link${active === section.id ? ' is-active' : ''}`}
                  aria-current={active === section.id ? 'page' : undefined}
                  onClick={() => setActive(section.id)}
                >
                  <Icon name={section.icon} />
                  {section.label}
                </button>
              ))}
            </>
          )}
          {about.length > 0 && (
            <>
              <span className="settings__nav-label">about</span>
              {about.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  className={`settings__link${active === section.id ? ' is-active' : ''}`}
                  aria-current={active === section.id ? 'page' : undefined}
                  onClick={() => setActive(section.id)}
                >
                  <Icon name={section.icon} />
                  {section.label}
                </button>
              ))}
            </>
          )}
          {visible.length === 0 && (
            <span className="muted" style={{ padding: '10px 12px', fontSize: 12.5 }}>
              No settings match “{filter.trim()}”.
            </span>
          )}
        </nav>
      </aside>

      <div className="settings__main" role="region" aria-label="Settings options">
        {renderSection()}
      </div>
    </div>
  )
}
