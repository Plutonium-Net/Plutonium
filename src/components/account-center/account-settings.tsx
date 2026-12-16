import { useEffect, useState, type ReactNode } from 'react'
import { useAccount } from '@/hooks/use-account'
import { useProfilePhoto } from '@/hooks/use-profile-photo'
import {
  changePassword,
  deleteAccount,
  getAIUsage,
  getDoc,
  signOut,
  updateProfile,
} from '@/lib/cloud-store'

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong'
}

/* One setting: a title, a short line that says what it does, then the control. */
function Row({
  id,
  title,
  desc,
  children,
}: {
  id?: string
  title: string
  desc: string
  children: ReactNode
}) {
  return (
    <section className="settings-page__row" id={id}>
      <h2 className="settings-page__row-title">{title}</h2>
      <p className="settings-page__row-desc">{desc}</p>
      {children}
    </section>
  )
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .map((part) => part[0] ?? '')
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'U'
  )
}

/* The account settings, drawn as the same rows as the rest of the page. */
export default function AccountSettings() {
  const { user } = useAccount()
  const { photo, fileRef, pickPhoto } = useProfilePhoto(user)

  const [name, setName] = useState(user?.displayName ?? '')
  const [password, setPassword] = useState('')
  const [usage, setUsage] = useState<{ remaining: number; max: number } | null>(null)
  const [usageState, setUsageState] = useState<'loading' | 'ready' | 'unavailable'>('loading')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (!user) return
    let alive = true
    void getAIUsage().then((value) => {
      if (!alive) return
      setUsage(value)
      setUsageState(value ? 'ready' : 'unavailable')
    })
    return () => {
      alive = false
    }
  }, [user])

  useEffect(() => {
    setName(user?.displayName ?? '')
  }, [user])

  if (!user) return null

  const displayName = user.displayName || user.email.split('@')[0] || 'User'

  async function saveName() {
    const next = name.trim()
    if (!next || next === user?.displayName) {
      setName(user?.displayName ?? '')
      return
    }
    setBusy(true)
    setNote(null)
    try {
      await updateProfile(next)
      setNote({ kind: 'ok', text: 'Name updated.' })
    } catch (error) {
      setName(user?.displayName ?? '')
      setNote({ kind: 'error', text: message(error) })
    } finally {
      setBusy(false)
    }
  }

  async function savePassword() {
    if (password.length < 6) {
      setNote({ kind: 'error', text: 'Choose a password with at least 6 characters.' })
      return
    }
    setBusy(true)
    setNote(null)
    try {
      await changePassword(password)
      setPassword('')
      setNote({ kind: 'ok', text: 'Password updated.' })
    } catch (error) {
      setNote({ kind: 'error', text: message(error) })
    } finally {
      setBusy(false)
    }
  }

  async function exportData() {
    setBusy(true)
    setNote(null)
    const grab = (key: string) => {
      try {
        return JSON.parse(sessionStorage.getItem(key) ?? 'null')
      } catch {
        return null
      }
    }
    try {
      const data = {
        exportedAt: new Date().toISOString(),
        account: { email: user?.email, displayName: user?.displayName },
        cloud: { tabs: await getDoc('tabs'), preferences: await getDoc('preferences') },
        local: { pins: grab('plu_pins'), net: grab('plu_net') },
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const anchor = document.createElement('a')
      const href = URL.createObjectURL(blob)
      anchor.href = href
      anchor.download = `plutonium-account-data-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(href), 2000)
      setNote({ kind: 'ok', text: 'Export downloaded.' })
    } catch {
      setNote({ kind: 'error', text: 'Could not build the export.' })
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    setBusy(true)
    try {
      await deleteAccount()
      setNote(null)
    } catch (error) {
      setNote({ kind: 'error', text: message(error) })
      setBusy(false)
    }
  }

  return (
    <div className="settings-page__account">
      {note && (
        <p className={`settings-page__note settings-page__note--${note.kind}`} role="status">
          {note.text}
        </p>
      )}

      <div className="settings-page__grid">
        <Row title="account photo" desc="click the picture to pick a new one.">
          <div className="settings-page__control">
            <button
              type="button"
              className="settings-page__avatar"
              onClick={() => fileRef.current?.click()}
              aria-label="Change photo"
              title="Change photo"
            >
              {photo ? <img src={photo} alt="" draggable={false} /> : <span>{initials(displayName)}</span>}
            </button>
            <button type="button" className="settings-page__action" onClick={() => fileRef.current?.click()}>
              Change
            </button>
          </div>
        </Row>

        <Row title="display name" desc="the name shown on your account.">
          <div className="settings-page__control">
            <input
              className="settings-page__input"
              type="text"
              maxLength={40}
              value={name}
              placeholder={displayName}
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void saveName()
              }}
            />
            <button type="button" className="settings-page__action" disabled={busy} onClick={() => void saveName()}>
              Save
            </button>
          </div>
        </Row>

        <Row title="email" desc="the address you sign in with.">
          <div className="settings-page__control settings-page__control--static">{user.email}</div>
        </Row>

        <Row title="password" desc="use at least 6 characters.">
          <div className="settings-page__control">
            <input
              className="settings-page__input"
              type="password"
              autoComplete="new-password"
              placeholder="New password"
              value={password}
              disabled={busy}
              onChange={(event) => setPassword(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void savePassword()
              }}
            />
            <button type="button" className="settings-page__action" disabled={busy} onClick={() => void savePassword()}>
              Save
            </button>
          </div>
        </Row>

        <Row title="export my data" desc="download your account, synced tabs and saved preferences.">
          <div className="settings-page__control">
            <span className="settings-page__control-text">JSON file</span>
            <button type="button" className="settings-page__action" disabled={busy} onClick={() => void exportData()}>
              Export
            </button>
          </div>
        </Row>

        <Row title="ai usage" desc="how many AI requests you have left in this window.">
          <div className="settings-page__control">
            {usageState === 'loading' && (
              <span className="settings-page__control-text settings-page__control-text--loading">
                <img className="settings-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                Loading…
              </span>
            )}
            {usageState === 'unavailable' && <span className="settings-page__control-text">AI usage unavailable.</span>}
            {usageState === 'ready' && usage && (
              <>
                <span className="settings-page__meter" aria-hidden="true">
                  <span
                    className="settings-page__meter-fill"
                    style={{ width: `${Math.max(0, Math.min(100, Math.round((usage.remaining / usage.max) * 100)))}%` }}
                  />
                </span>
                <span className="settings-page__control-text">
                  {usage.remaining} of {usage.max} left
                </span>
              </>
            )}
          </div>
        </Row>

        <Row title="sign out" desc="leave this account on this device.">
          <div className="settings-page__control">
            <span className="settings-page__control-text">{user.email}</span>
            <button type="button" className="settings-page__action" onClick={() => signOut()}>
              Sign out
            </button>
          </div>
        </Row>

        <Row title="delete account" desc="remove this account and its synced data for good.">
          <div className="settings-page__control">
            {confirmDelete ? (
              <>
                <span className="settings-page__control-text">This cannot be undone.</span>
                <button
                  type="button"
                  className="settings-page__action settings-page__action--ghost"
                  disabled={busy}
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancel
                </button>
                <button type="button" className="settings-page__action" disabled={busy} onClick={() => void remove()}>
                  Delete
                </button>
              </>
            ) : (
              <button type="button" className="settings-page__action settings-page__action--ghost" onClick={() => setConfirmDelete(true)}>
                Delete account
              </button>
            )}
          </div>
        </Row>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          pickPhoto(event.target.files?.[0])
          event.target.value = ''
        }}
      />
    </div>
  )
}
