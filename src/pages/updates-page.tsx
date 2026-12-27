import { useEffect, useRef } from 'react'
import Icon from '@/ui/icon'
import { UPDATES } from '@/lib/updates'
import { onPageAction } from '@/lib/context-actions'
import './updates-page.css'

/* Updates: every Plutonium version and what changed in it, newest first. */
export default function UpdatesPage() {
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(
    () =>
      onPageAction((id) => {
        const root = rootRef.current
        if (!root) return
        if (id === 'top') {
          root.closest('.page')?.scrollTo({ top: 0, behavior: 'smooth' })
          return
        }
        if (id.startsWith('jump:')) {
          const version = id.slice(5)
          root.querySelector(`[data-version="${version}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
      }),
    [],
  )

  return (
    <div className="feature updates" ref={rootRef}>
      <div className="feature__hero">
        <span className="feature__icon">
          <Icon name="new_releases" />
        </span>
        <div>
          <h1>Updates</h1>
          <p>Every version of Plutonium and what changed in it.</p>
        </div>
      </div>

      {UPDATES.map((update, index) => (
        <section key={`${update.version}-${update.date}`} className="updates__card" data-version={update.version}>
          <header className="updates__head">
            <div className="updates__title-row">
              <h2 className="updates__version">{update.version}</h2>
              {update.title && <span className="updates__name">{update.title}</span>}
              {index === 0 && <span className="chip chip--primary">Latest</span>}
            </div>
            <span className="updates__date">{update.date}</span>
          </header>

          {update.summary && <p className="updates__summary">{update.summary}</p>}

          {update.sections.map((section, sectionIndex) => (
            <div key={section.title ?? sectionIndex} className="updates__section">
              {section.title && <h3 className="updates__section-title">{section.title}</h3>}
              <ul className="updates__list">
                {section.items.map((item) => (
                  <li key={item}>
                    <Icon name="check_circle" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}
