import { Fragment } from 'react'
import GlassPanel from '@/components/glass-panel/glass-panel'
import { useCloak } from '@/hooks/use-cloak'
import { CLOAK_PRESETS } from '@/lib/cloak-presets'
import { setCloakScope, setCloakTarget, type CloakScope } from '@/lib/cloak'
import './tab-cloak-menu.css'

const SECTIONS: Array<{ id: CloakScope; name: string; hint?: string }> = [
  {
    id: 'tab',
    name: 'Tab cloaking',
  },
  {
    id: 'global',
    name: 'Global cloaking',
    hint: 'Show the cover site on load, then swap in the app after 5 seconds.',
  },
]

export default function TabCloakMenu({ onClose }: { onClose: () => void }) {
  const cloak = useCloak()

  return (
    <GlassPanel className="tab-cloak-menu" tint>
      <div className="tab-cloak-menu__head">
        <span className="tab-cloak-menu__title">Cloaking</span>
        <button className="tab-cloak-menu__close" type="button" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>

      {SECTIONS.map((section) => {
        const on = cloak[section.id]
        return (
          <Fragment key={section.id}>
            <button
              className={`tab-cloak-menu__section${section.hint ? '' : ' tab-cloak-menu__section--plain'}${on ? ' is-on' : ''}`}
              type="button"
              role="switch"
              aria-checked={on}
              aria-label={section.name}
              onClick={() => setCloakScope(section.id, !on)}
            >
              <span className="tab-cloak-menu__copy">
                <span className="tab-cloak-menu__section-name">{section.name}</span>
                {section.hint && <span className="tab-cloak-menu__hint">{section.hint}</span>}
              </span>
              <span className={`tab-cloak-menu__switch${on ? ' is-on' : ''}`} aria-hidden="true">
                <span className="tab-cloak-menu__knob" />
              </span>
            </button>

            {section.id === 'tab' && (
              <div className="tab-cloak-menu__sub">
                <span className="tab-cloak-menu__sub-name">Tab cloaks</span>
                {CLOAK_PRESETS.map((preset) => {
                  const active = cloak.target === preset.id
                  return (
                    <button
                      key={preset.id}
                      className={`tab-cloak-menu__option${active ? ' is-on' : ''}`}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setCloakTarget(preset.id)
                        if (preset.id !== 'none' && !cloak.tab) setCloakScope('tab', true)
                      }}
                    >
                      <span className="tab-cloak-menu__option-name">
                        <img
                          className="tab-cloak-menu__option-icon"
                          src={preset.icon}
                          alt=""
                          width={14}
                          height={14}
                        />
                        {preset.name}
                      </span>
                      <span className="tab-cloak-menu__check" aria-hidden="true">
                        ✓
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </Fragment>
        )
      })}
    </GlassPanel>
  )
}
