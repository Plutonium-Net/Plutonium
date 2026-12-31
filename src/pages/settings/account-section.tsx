import { useEffect, useState, type FormEvent } from 'react'
import Icon from '@/ui/icon'
import AuthPanel from '@/ui/auth-panel'
import Switch from '@/ui/switch'
import { useAccount } from '@/hooks/use-account'
import { setAdultAllowed, useAdultAllowed } from '@/lib/adult-content'
import { clearLockPin, isValidPin, saveLockPin, useLockPin } from '@/lib/lock-pin'
import { restartTutorial } from '@/lib/tutorial'

function LockPinCard() {
  const { user } = useAccount()
  const pin = useLockPin()
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  useEffect(() => {
    setValue('')
    setNote(null)
  }, [user?.uid])

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (!isValidPin(value)) {
      setNote({ kind: 'error', text: 'Use 4 to 6 digits, 0 to 9 only.' })
      return
    }
    setBusy(true)
    saveLockPin(value)
    setValue('')
    setBusy(false)
    setNote({ kind: 'ok', text: 'Lock screen PIN saved.' })
  }

  function remove() {
    clearLockPin()
    setValue('')
    setNote({ kind: 'ok', text: 'Lock screen PIN removed.' })
  }

  return (
    <section className="settings-card glass">
      <h2 className="settings-card__title">Lock screen PIN</h2>
      {user ? (
        <>
          <p className="settings-card__desc">
            Set a 4 to 6 digit PIN to unlock Plutonium from the lock screen, instead of your password. The PIN is saved
            to your account.
          </p>
          {pin && (
            <div className="acct-note acct-note--ok">
              <Icon name="pin" />
              PIN set: {'•'.repeat(pin.length)}
            </div>
          )}
          <form className="acct-inline" onSubmit={save}>
            <label className="field">
              <Icon name="pin" />
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                pattern="[0-9]*"
                maxLength={6}
                placeholder={pin ? 'New 4-6 digit PIN' : '4-6 digit PIN'}
                aria-label="Lock screen PIN"
                value={value}
                onChange={(event) => {
                  setValue(event.target.value.replace(/\D/g, '').slice(0, 6))
                  setNote(null)
                }}
              />
            </label>
            <button type="submit" className="btn btn--outlined acct-btn-sm" disabled={busy}>
              {pin ? 'Update' : 'Save'}
            </button>
          </form>
          {note && <div className={`acct-note acct-note--${note.kind}`}>{note.text}</div>}
          {pin && (
            <button type="button" className="btn btn--outlined acct-btn-sm" onClick={remove}>
              <Icon name="delete" />
              Remove PIN
            </button>
          )}
        </>
      ) : (
        <p className="settings-card__desc">Sign in to your account to set a lock screen PIN.</p>
      )}
    </section>
  )
}

function AdultSettingCard() {
  const { user } = useAccount()
  const allowed = useAdultAllowed()
  return (
    <section className="settings-card glass">
      <h2 className="settings-card__title">18+ content</h2>
      <p className="settings-card__desc">
        Set whether you are 18 or older. This unlocks 18+ literature and media on Plutonium. You can change this only
        here, in Account settings.
      </p>
      <div className="setting-row">
        <div>
          <div className="setting-row__title">I am 18 or older</div>
          <div className="setting-row__desc">
            {allowed ? '18+ literature and media are unlocked.' : '18+ literature and media are locked.'}{' '}
            {user
              ? 'This setting is saved to your account.'
              : 'Sign in to sync this setting to your account. Otherwise it is saved on this device.'}
          </div>
        </div>
        <div className="setting-row__control">
          <span className="setting-row__value">{allowed ? 'On' : 'Off'}</span>
          <Switch label="I am 18 or older" checked={allowed} onChange={setAdultAllowed} />
        </div>
      </div>
    </section>
  )
}

function TutorialCard() {
  return (
    <section className="settings-card glass">
      <h2 className="settings-card__title">Guided tour</h2>
      <p className="settings-card__desc">
        Start the step-by-step tour of Plutonium again. It opens the sidebar, menus and launcher and shows you where everything is.
      </p>
      <button type="button" className="btn btn--outlined acct-btn-sm" onClick={restartTutorial}>
        <Icon name="replay" />
        Start the tour again
      </button>
    </section>
  )
}

export default function AccountSection() {
  return (
    <>
      <div className="settings__header">
        <h1>Account</h1>
        <p>Sign in to sync settings, schemes, history and supported data through Firebase.</p>
      </div>
      <TutorialCard />
      <section className="settings-card glass">
        <h2 className="settings-card__title">Your Plutonium account</h2>
        <p className="settings-card__desc">
          One account works across the old client and v4. Password, OAuth and Chirp sign-in use the Plutonium API.
        </p>
        <AuthPanel />
      </section>
      <AdultSettingCard />
      <LockPinCard />
    </>
  )
}
