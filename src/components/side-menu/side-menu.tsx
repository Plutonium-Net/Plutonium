import { useState, type ReactNode } from 'react'
import './side-menu.css'

type PanelId = 'history' | 'info' | 'proxy' | 'region' | 'customize' | 'performance' | 'cloak'

type MenuItem = {
  id: string
  label: string
  panel?: PanelId
  icon: ReactNode
}

const ITEMS: MenuItem[] = [
  {
    id: 'history',
    label: 'History',
    panel: 'history',
    icon: (
      <>
        <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
        <path d="M3 3v5h5" />
        <path d="M12 7v5l4 2" />
      </>
    ),
  },
  {
    id: 'proxy',
    label: 'Proxy engine',
    panel: 'proxy',
    icon: (
      <>
        <rect width="20" height="8" x="2" y="2" rx="2" />
        <rect width="20" height="8" x="2" y="14" rx="2" />
        <path d="M6 6h.01" />
        <path d="M6 18h.01" />
      </>
    ),
  },
  {
    id: 'wisp',
    label: 'Proxy region',
    panel: 'region',
    icon: (
      <>
        <circle cx="12" cy="12" r="10" />
        <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
        <path d="M2 12h20" />
      </>
    ),
  },
  {
    id: 'customize',
    label: 'Customize',
    panel: 'customize',
    icon: (
      <>
        <path d="M9.06 11.9l8.07-8.06a2.85 2.85 0 1 1 4.03 4.03l-8.06 8.08" />
        <path d="M7.07 14.94c-1.66 0-3 1.35-3 3.02 0 1.33-2.5 1.52-2 2.02 1.08 1.1 2.49 2.02 4 2.02 2.2 0 4-1.8 4-4.04a3.01 3.01 0 0 0-3-3.02z" />
      </>
    ),
  },
  {
    id: 'cloak',
    label: 'Cloaking',
    panel: 'cloak',
    icon: (
      <>
        <path d="M9 10h.01" />
        <path d="M15 10h.01" />
        <path d="M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z" />
      </>
    ),
  },
  {
    id: 'performance',
    label: 'Performance Mode',
    panel: 'performance',
    icon: (
      <>
        <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
        <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
      </>
    ),
  },
  {
    id: 'info',
    label: 'About',
    panel: 'info',
    icon: (
      <>
        <circle cx="12" cy="12" r="10" />
        <path d="M12 16v-4" />
        <path d="M12 8h.01" />
      </>
    ),
  },
]

// History, the proxy controls and Customize stay on the bar; the rest folds
// behind the chevron.
const PINNED = ITEMS.slice(0, 4)
const FOLDED = ITEMS.slice(4)

type SideMenuProps = {
  activePanel: PanelId | null
  onTogglePanel: (panel: PanelId) => void
}

export default function SideMenu({ activePanel, onTogglePanel }: SideMenuProps) {
  const [expanded, setExpanded] = useState(false)

  function renderItem(item: MenuItem) {
    return (
      <button
        key={item.id}
        className={`side-menu__btn${item.panel && item.panel === activePanel ? ' is-open' : ''}`}
        type="button"
        aria-label={item.label}
        title={item.label}
        aria-pressed={item.panel ? item.panel === activePanel : undefined}
        onClick={item.panel ? () => onTogglePanel(item.panel!) : undefined}
      >
        <svg
          className="side-menu__icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {item.icon}
        </svg>
      </button>
    )
  }

  return (
    <nav className="side-menu" aria-label="Home menu">
      {PINNED.map(renderItem)}

      <div id="side-menu-more" className={`side-menu__more${expanded ? ' is-open' : ''}`} inert={!expanded}>
        <div className="side-menu__more-inner">{FOLDED.map(renderItem)}</div>
      </div>

      <button
        className={`side-menu__btn side-menu__chevron${expanded ? ' is-open' : ''}`}
        type="button"
        aria-label={expanded ? 'Show less' : 'Show more'}
        title={expanded ? 'Show less' : 'Show more'}
        aria-expanded={expanded}
        aria-controls="side-menu-more"
        onClick={() => setExpanded((value) => !value)}
      >
        <svg
          className="side-menu__icon side-menu__chevron-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
    </nav>
  )
}
