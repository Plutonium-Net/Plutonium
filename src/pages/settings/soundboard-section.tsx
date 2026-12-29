import Switch from '@/ui/switch'
import { useAccount } from '@/hooks/use-account'
import { setBlockRemoteSounds, useBlockRemoteSounds } from '@/lib/soundboard-prefs'

export default function SoundboardSection() {
  const { user } = useAccount()
  const blocked = useBlockRemoteSounds()
  return (
    <>
      <div className="settings__header">
        <h1>Soundboard</h1>
        <p>Control who can play soundboard sounds on your open client.</p>
      </div>
      <section className="settings-card glass">
        <h2 className="settings-card__title">Sounds from friends</h2>
        <p className="settings-card__desc">
          Friends can send soundboard sounds to your open Plutonium client. Turn this on to stop them.
        </p>
        <div className="setting-row">
          <div>
            <div className="setting-row__title">Block sounds from friends</div>
            <div className="setting-row__desc">
              {blocked
                ? 'Friends cannot play sounds on your client. When they try, they get ACCESS DENIED and the soundbite plays at full volume.'
                : 'Friends can play soundboard sounds on your client.'}{' '}
              {user
                ? 'This setting is saved to your account.'
                : 'Sign in to sync this setting to your account. Otherwise it is saved on this device.'}
            </div>
          </div>
          <div className="setting-row__control">
            <span className="setting-row__value">{blocked ? 'On' : 'Off'}</span>
            <Switch label="Block soundboard sounds from friends" checked={blocked} onChange={setBlockRemoteSounds} />
          </div>
        </div>
      </section>
    </>
  )
}
