import { useState, type FormEvent } from 'react'
import { useAccount } from '@/features/hooks/use-account'
import { useAds } from '@/features/hooks/use-ads'
import { turnAdsOff, turnAdsOn } from '@/features/lib/ads'
import Toggle from '@/features/components/settings-page/toggle'

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong'
}

/* Ads: turn off ad screens with the admin password, or switch them back on. */
export default function Ads() {
  const { user } = useAccount()
  const { disabled, ready } = useAds()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  async function unlock(event: FormEvent) {
    event.preventDefault()
    if (!password || busy) return
    setBusy(true)
    setNote(null)
    try {
      await turnAdsOff(password)
      setPassword('')
      setNote({ kind: 'ok', text: 'Ads are off.' })
    } catch (error) {
      setNote({ kind: 'error', text: message(error) })
    } finally {
      setBusy(false)
    }
  }

  function enableAds() {
    setNote(null)
    turnAdsOn()
    setNote({ kind: 'ok', text: 'Ads are on again.' })
  }

  let desc = 'ads show before games, cloud gaming, playables and VMs. enter the admin password to turn them off.'
  if (!user) desc = 'sign in to turn off ads for your account.'
  else if (disabled) desc = 'ads are off for this account on every device you sign in on.'

  return (
    <div className="settings-page__account">
      {note && (
        <p className={`settings-page__note settings-page__note--${note.kind}`} role="status">
          {note.text}
        </p>
      )}

      <div className="settings-page__grid">
        <section className="settings-page__row settings-page__row--wide">
          <h2 className="settings-page__row-title">disable ads</h2>
          <p className="settings-page__row-desc">{desc}</p>

          {!user && (
            <div className="settings-page__control settings-page__control--static">
              Sign in to change this setting.
            </div>
          )}

          {user && !ready && (
            <div className="settings-page__control" role="status" aria-label="Loading ads setting">
              <img className="settings-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
            </div>
          )}

          {user && ready && disabled && (
            <div className="settings-page__control">
              <span className="settings-page__control-text">Ads off</span>
              <Toggle label="Disable ads" on onChange={enableAds} />
            </div>
          )}

          {user && ready && !disabled && (
            <form className="settings-page__control" onSubmit={unlock}>
              <input
                className="settings-page__input"
                type="password"
                autoComplete="off"
                placeholder="Admin password"
                aria-label="Admin password"
                value={password}
                disabled={busy}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="submit"
                className="settings-page__action"
                disabled={busy || !password}
              >
                {busy ? 'Checking…' : 'Turn off ads'}
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  )
}
