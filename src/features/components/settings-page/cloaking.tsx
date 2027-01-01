import { useCloak } from '@/features/hooks/use-cloak'
import { setCloakScope, setCloakTarget, type CloakTarget } from '@/features/lib/cloak'
import { CLOAK_PRESETS } from '@/features/lib/cloak-presets'
import SettingsSelect from '@/features/components/settings-page/select'
import Toggle from '@/features/components/settings-page/toggle'

/* Cloaking: dress the tab up as a school site. */
export default function Cloaking() {
  const cloak = useCloak()

  return (
    <div className="settings-page__account">
      <div className="settings-page__grid">
        <section className="settings-page__row">
          <h2 className="settings-page__row-title">new tabs</h2>
          <p className="settings-page__row-desc">cloak every new tab you open.</p>
          <div className="settings-page__control">
            <span className="settings-page__control-text">{cloak.tab ? 'On' : 'Off'}</span>
            <Toggle label="Cloak new tabs" on={cloak.tab} onChange={(value) => setCloakScope('tab', value)} />
          </div>
        </section>

        <section className="settings-page__row">
          <h2 className="settings-page__row-title">whole window</h2>
          <p className="settings-page__row-desc">cloak the title and icon of the browser tab this page runs in.</p>
          <div className="settings-page__control">
            <span className="settings-page__control-text">{cloak.global ? 'On' : 'Off'}</span>
            <Toggle
              label="Cloak the window"
              on={cloak.global}
              onChange={(value) => setCloakScope('global', value)}
            />
          </div>
        </section>

        <section className="settings-page__row settings-page__row--wide">
          <h2 className="settings-page__row-title">disguise</h2>
          <p className="settings-page__row-desc">the site the tab pretends to be.</p>
          <SettingsSelect
            label="Disguise"
            flag={false}
            value={cloak.target}
            options={CLOAK_PRESETS.map((preset) => ({
              id: preset.id,
              label: preset.name,
              note: preset.title,
              icon: preset.icon,
            }))}
            onChange={(id) => setCloakTarget(id as CloakTarget)}
          />
        </section>
      </div>
    </div>
  )
}
