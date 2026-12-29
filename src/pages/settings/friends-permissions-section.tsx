import Switch from '@/ui/switch'
import { useAccount } from '@/hooks/use-account'
import {
  setBlockRemoteImages,
  setBlockRemoteReload,
  setBlockRemoteSounds,
  useFriendsPermissions,
} from '@/lib/friends-permissions'

export default function FriendsPermissionsSection() {
  const { user } = useAccount()
  const permissions = useFriendsPermissions()
  return (
    <>
      <div className="settings__header">
        <h1>Friends permissions</h1>
        <p>Control what friends can do on your open Plutonium client.</p>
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
              {permissions.blockSounds
                ? 'Friends cannot play sounds on your client. When they try, they get ACCESS DENIED and the soundbite plays at full volume.'
                : 'Friends can play soundboard sounds on your client.'}{' '}
              {user
                ? 'This setting is saved to your account.'
                : 'Sign in to sync this setting to your account. Otherwise it is saved on this device.'}
            </div>
          </div>
          <div className="setting-row__control">
            <span className="setting-row__value">{permissions.blockSounds ? 'On' : 'Off'}</span>
            <Switch
              label="Block soundboard sounds from friends"
              checked={permissions.blockSounds}
              onChange={setBlockRemoteSounds}
            />
          </div>
        </div>
      </section>

      <section className="settings-card glass">
        <h2 className="settings-card__title">Images from friends</h2>
        <p className="settings-card__desc">
          Verified admins can show one image full screen on a friend&apos;s open client from Admin screens. Turn this
          on to stop them.
        </p>
        <div className="setting-row">
          <div>
            <div className="setting-row__title">No sending images</div>
            <div className="setting-row__desc">
              {permissions.blockImages
                ? 'Friends cannot show images full screen on your client, even with the admin password.'
                : 'Friends who verified the admin password can show an image full screen on your client.'}{' '}
              {user
                ? 'This setting is saved to your account.'
                : 'Sign in to sync this setting to your account. Otherwise it is saved on this device.'}
            </div>
          </div>
          <div className="setting-row__control">
            <span className="setting-row__value">{permissions.blockImages ? 'On' : 'Off'}</span>
            <Switch
              label="No sending images from friends"
              checked={permissions.blockImages}
              onChange={setBlockRemoteImages}
            />
          </div>
        </div>
      </section>

      <section className="settings-card glass">
        <h2 className="settings-card__title">Remote reload</h2>
        <p className="settings-card__desc">
          People with the admin password can reload every open Plutonium client signed in with your account. Turn this
          on to stop them.
        </p>
        <div className="setting-row">
          <div>
            <div className="setting-row__title">No remote reload</div>
            <div className="setting-row__desc">
              {permissions.blockReload
                ? 'Your open client ignores reload signals from other people.'
                : 'People with the admin password can reload your open Plutonium client.'}{' '}
              {user
                ? 'This setting is saved to your account.'
                : 'Sign in to sync this setting to your account. Otherwise it is saved on this device.'}
            </div>
          </div>
          <div className="setting-row__control">
            <span className="setting-row__value">{permissions.blockReload ? 'On' : 'Off'}</span>
            <Switch
              label="No remote reload of my client"
              checked={permissions.blockReload}
              onChange={setBlockRemoteReload}
            />
          </div>
        </div>
      </section>
    </>
  )
}
