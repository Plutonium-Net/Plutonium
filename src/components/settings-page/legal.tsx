import { useState } from 'react'
import LegalDoc from '@/components/legal-panel/legal-doc'
import { LEGAL_DOCS, legalDoc, type LegalSection } from '@/lib/legal'
import '@/components/legal-panel/legal-panel.css'

/* pluto://settings legal: the same two documents the old dialog showed. */
export default function Legal() {
  const [section, setSection] = useState<LegalSection>('terms')
  const doc = legalDoc(section)

  return (
    <div className="settings-page__account">
      <div className="settings-page__grid">
        <section className="settings-page__row settings-page__row--wide">
          <h2 className="settings-page__row-title">legal</h2>
          <p className="settings-page__row-desc">the terms you agree to and the data we keep.</p>
          <div className="settings-page__control settings-page__links">
            {LEGAL_DOCS.map((entry) => {
              const on = entry.id === section
              return (
                <button
                  key={entry.id}
                  type="button"
                  className={`settings-page__action${on ? '' : ' settings-page__action--ghost'}`}
                  aria-pressed={on}
                  onClick={() => setSection(entry.id)}
                >
                  {entry.title}
                </button>
              )
            })}
          </div>
        </section>

        <section className="settings-page__row settings-page__row--wide settings-page__legal">
          <LegalDoc
            markdown={doc.markdown}
            onLink={(href) => setSection(href === '#terms' ? 'terms' : 'privacy')}
          />
        </section>
      </div>
    </div>
  )
}
