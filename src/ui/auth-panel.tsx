import { useEffect, useState, type FormEvent } from 'react'
import Icon from '@/ui/icon'
import ProfileAvatar from '@/features/components/profile-avatar/profile-avatar'
import { useAccount } from '@/hooks/use-account'
import { useProfilePhoto } from '@/hooks/use-profile-photo'
import { loadAccount } from '@/features/lib/pchat/api'
import { BIO_MAX, saveAccountBio } from '@/features/lib/social/api'
import {
  changePassword,
  deleteAccount,
  getAIUsage,
  getDoc,
  getProviders,
  linkWithOAuth,
  signInWithOAuth,
  unlinkProvider,
  updateProfile,
  type AuthProvider,
  type OAuthProvider,
} from '@/lib/cloud-store'
import { pushToast } from '@/lib/toast'
import { requestTutorial } from '@/lib/tutorial'
import ProviderLogo from '@/ui/provider-logo'

const OAUTH: { id: OAuthProvider; label: string }[] = [
  { id: 'google', label: 'Continue with Google' },
  { id: 'github', label: 'Continue with GitHub' },
  { id: 'chirp', label: 'Continue with Chirp' },
]

const PROVIDERS: { id: string; label: string; icon?: string; oauth?: OAuthProvider }[] = [
  { id: 'password', label: 'Email & password', icon: 'mail' },
  { id: 'google.com', label: 'Google', oauth: 'google' },
  { id: 'github.com', label: 'GitHub', oauth: 'github' },
  { id: 'chirp', label: 'Chirp', oauth: 'chirp' },
]

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong'
}

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export default function AuthPanel({ onDone }: { onDone?: () => void }) {
  const { user, signIn, signUp, signOut } = useAccount()
  const { photo, fileRef, pickPhoto } = useProfilePhoto(user)
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [displayName, setDisplayName] = useState('')
  const [editingName, setEditingName] = useState(false)
  const [bio, setBio] = useState('')
  const [savedBio, setSavedBio] = useState('')
  const [bioReady, setBioReady] = useState(false)
  const [providers, setProviders] = useState<AuthProvider[] | null>(null)
  const [newPassword, setNewPassword] = useState('')
  const [usage, setUsage] = useState<{ remaining: number; max: number } | null>(null)
  const [usageState, setUsageState] = useState<'loading' | 'ready' | 'unavailable'>('loading')
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const uid = user?.uid ?? ''

  useEffect(() => {
    setDisplayName(user?.displayName ?? '')
    setEditingName(false)
    setNote(null)
    if (!user) return
    let alive = true
    setBioReady(false)
    void loadAccount(user.uid)
      .then((account) => {
        if (!alive) return
        const value = account?.bio ?? ''
        setBio(value)
        setSavedBio(value)
        setBioReady(Boolean(account))
      })
      .catch(() => {
        if (alive) setBioReady(false)
      })
    void getProviders()
      .then((list) => {
        if (alive) setProviders(list)
      })
      .catch(() => {
        if (alive) setProviders([])
      })
    setUsageState('loading')
    void getAIUsage().then((value) => {
      if (!alive) return
      setUsage(value)
      setUsageState(value ? 'ready' : 'unavailable')
    })
    return () => {
      alive = false
    }
  }, [uid, user])

  if (user) {
    const display = user.displayName || user.email
    const linked = new Set((providers ?? []).map((entry) => entry.providerId))
    const single = (providers ?? []).length <= 1
    const hasPassword = linked.has('password')

    async function saveName() {
      setEditingName(false)
      const next = displayName.trim()
      if (!next || next === user?.displayName) {
        setDisplayName(user?.displayName ?? '')
        return
      }
      setBusy(true)
      setNote(null)
      try {
        await updateProfile(next)
        setNote({ kind: 'ok', text: 'Name updated.' })
      } catch (err) {
        setDisplayName(user?.displayName ?? '')
        setNote({ kind: 'error', text: message(err) })
      } finally {
        setBusy(false)
      }
    }

    async function saveBio() {
      if (!bioReady) return
      const next = bio.trim()
      if (next === savedBio) {
        setBio(savedBio)
        return
      }
      setBusy(true)
      setNote(null)
      try {
        const updated = await saveAccountBio(user!.uid, next)
        const value = updated.bio ?? ''
        setBio(value)
        setSavedBio(value)
        setNote({ kind: 'ok', text: 'Bio saved.' })
      } catch (err) {
        setNote({ kind: 'error', text: message(err) })
      } finally {
        setBusy(false)
      }
    }

    async function savePassword() {
      if (newPassword.length < 6) {
        setNote({ kind: 'error', text: 'Choose a password with at least 6 characters.' })
        return
      }
      setBusy(true)
      setNote(null)
      try {
        await changePassword(newPassword)
        setNewPassword('')
        setNote({ kind: 'ok', text: 'Password updated.' })
      } catch (err) {
        setNote({ kind: 'error', text: message(err) })
      } finally {
        setBusy(false)
      }
    }

    async function link(provider: OAuthProvider) {
      setBusy(true)
      setNote(null)
      try {
        await linkWithOAuth(provider)
        setProviders(await getProviders())
        setNote({ kind: 'ok', text: 'Sign-in method linked.' })
      } catch (err) {
        setNote({ kind: 'error', text: message(err) })
      } finally {
        setBusy(false)
      }
    }

    async function unlink(providerId: string) {
      setBusy(true)
      setNote(null)
      try {
        await unlinkProvider(providerId)
        setProviders(await getProviders())
        setNote({ kind: 'ok', text: 'Sign-in method unlinked.' })
      } catch (err) {
        setNote({ kind: 'error', text: message(err) })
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
          account: { email: user!.email, displayName: user!.displayName, bio: savedBio },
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
        try {
          localStorage.removeItem(`plu_avatar_${user!.uid}`)
        } catch {
        }
        pushToast('Account deleted', 'delete')
        onDone?.()
      } catch (err) {
        setNote({ kind: 'error', text: message(err) })
        setBusy(false)
      }
    }

    return (
      <div className="acct">
        <div className="profile-row">
          <button
            type="button"
            className="acct-avatar"
            onClick={() => fileRef.current?.click()}
            title="Change photo"
            aria-label="Change photo"
          >
            <ProfileAvatar photoUrl={photo} name={display} fill />
            <span className="acct-avatar__edit" aria-hidden="true">
              <Icon name="photo_camera" />
            </span>
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            {editingName ? (
              <input
                className="acct-name-input"
                type="text"
                maxLength={40}
                autoFocus
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                onBlur={() => void saveName()}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void saveName()
                  if (event.key === 'Escape') {
                    setDisplayName(user.displayName)
                    setEditingName(false)
                  }
                }}
              />
            ) : (
              <button
                type="button"
                className="acct-name"
                onClick={() => {
                  setDisplayName(display)
                  setEditingName(true)
                }}
                title="Edit name"
              >
                {display}
                <Icon name="edit" />
              </button>
            )}
            <div className="profile-mail">{user.email}</div>
          </div>
          <span className="chip chip--primary">
            <Icon name="cloud_done" />
            Synced
          </span>
        </div>
        <div className="divider" />

        {note && <div className={`acct-note acct-note--${note.kind}`}>{note.text}</div>}

        <div className="acct-section">
          <div className="acct-section__label">Bio</div>
          <textarea
            className="acct-textarea"
            maxLength={BIO_MAX}
            rows={2}
            value={bio}
            placeholder={bioReady ? 'Tell people a little about you.' : 'Claim your handle to edit your bio.'}
            disabled={busy || !bioReady}
            onChange={(event) => setBio(event.target.value)}
          />
          <div className="acct-bio-foot">
            <span className="acct-bio-count">
              {bio.length}/{BIO_MAX}
            </span>
            <button
              type="button"
              className="btn btn--outlined acct-btn-sm"
              disabled={busy || !bioReady || bio.trim() === savedBio}
              onClick={() => void saveBio()}
            >
              Save bio
            </button>
          </div>
        </div>

        <div className="acct-section">
          <div className="acct-section__label">Sign-in methods</div>
          {providers === null && (
            <div className="acct-hint acct-hint--loading">
              <span className="spinner" />
              Loading…
            </div>
          )}
          {providers !== null &&
            PROVIDERS.map((provider) => {
              const isLinked = linked.has(provider.id)
              return (
                <div className="acct-provider" key={provider.id}>
                  <span className="acct-provider__icon">
                    {provider.oauth ? <ProviderLogo id={provider.oauth} /> : <Icon name={provider.icon ?? 'mail'} />}
                  </span>
                  <span className="acct-provider__name">{provider.label}</span>
                  {isLinked ? (
                    single ? (
                      <span className="acct-provider__state">Linked</span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn--outlined acct-btn-sm"
                        disabled={busy}
                        onClick={() => void unlink(provider.id)}
                      >
                        Unlink
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      className="btn btn--outlined acct-btn-sm"
                      disabled={busy}
                      onClick={() => {
                        if (provider.id === 'password') {
                          document.getElementById('acct-new-password')?.focus()
                          return
                        }
                        if (provider.oauth) void link(provider.oauth)
                      }}
                    >
                      {provider.id === 'password' ? 'Set' : 'Link'}
                    </button>
                  )}
                </div>
              )
            })}
        </div>

        <div className="acct-section">
          <div className="acct-section__label">{hasPassword ? 'Change password' : 'Set a password'}</div>
          <div className="acct-inline">
            <label className="field">
              <Icon name="lock" />
              <input
                id="acct-new-password"
                type="password"
                autoComplete="new-password"
                placeholder="New password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void savePassword()
                }}
              />
            </label>
            <button type="button" className="btn btn--outlined acct-btn-sm" disabled={busy} onClick={() => void savePassword()}>
              {hasPassword ? 'Update' : 'Save'}
            </button>
          </div>
        </div>

        <div className="acct-section">
          <div className="acct-section__label">Data</div>
          <button type="button" className="btn btn--outlined acct-btn-sm" disabled={busy} onClick={() => void exportData()}>
            <Icon name="download" />
            Export my data
          </button>
        </div>

        <div className="acct-section">
          <div className="acct-section__label">AI usage</div>
          {usageState === 'loading' && (
            <div className="acct-hint acct-hint--loading">
              <span className="spinner" />
              Loading…
            </div>
          )}
          {usageState === 'unavailable' && <div className="acct-hint">AI usage unavailable.</div>}
          {usageState === 'ready' && usage && (
            <div className="acct-quota">
              <span className="acct-quota__track">
                <span
                  className="acct-quota__bar"
                  style={{ width: `${Math.max(0, Math.min(100, Math.round((usage.remaining / usage.max) * 100)))}%` }}
                />
              </span>
              <span className="acct-quota__text">
                {usage.remaining} of {usage.max} AI requests left in this window
              </span>
            </div>
          )}
        </div>

        <div className="acct-section acct-section--danger">
          {confirmDelete ? (
            <>
              <div className="acct-note acct-note--error">
                Delete this account? Your synced data is removed with it and this cannot be undone.
              </div>
              <div className="acct-inline">
                <button type="button" className="btn btn--outlined acct-btn-sm" onClick={() => setConfirmDelete(false)} disabled={busy}>
                  Cancel
                </button>
                <button type="button" className="btn btn--tonal acct-btn-sm acct-btn--danger" onClick={() => void remove()} disabled={busy}>
                  Delete forever
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              className="btn btn--outlined acct-btn-sm acct-btn--danger"
              onClick={() => setConfirmDelete(true)}
            >
              <Icon name="delete" />
              Delete account
            </button>
          )}
        </div>

        <div className="auth-row">
          <button
            type="button"
            className="btn btn--outlined"
            onClick={() => {
              signOut()
              pushToast('Signed out', 'logout')
              onDone?.()
            }}
          >
            <Icon name="logout" />
            Sign out
          </button>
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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError(null)
    setBusy(true)
    try {
      if (mode === 'signin') {
        await signIn(email.trim(), password)
        pushToast('Signed in', 'login')
      } else {
        await signUp(email.trim(), password, name.trim())
        requestTutorial('signup')
        pushToast('Account created', 'person_add')
      }
      setPassword('')
      onDone?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  async function oauth(provider: OAuthProvider) {
    if (busy) return
    setError(null)
    setBusy(true)
    try {
      await signInWithOAuth(provider)
      requestTutorial('unseen')
      pushToast('Signed in', 'login')
      onDone?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="modal__tabs" role="tablist">
        <button
          type="button"
          className={`btn ${mode === 'signin' ? 'btn--tonal' : 'btn--outlined'}`}
          onClick={() => setMode('signin')}
        >
          Sign in
        </button>
        <button
          type="button"
          className={`btn ${mode === 'signup' ? 'btn--tonal' : 'btn--outlined'}`}
          onClick={() => setMode('signup')}
        >
          Create account
        </button>
      </div>

      <form className="auth-form" onSubmit={submit}>
        {mode === 'signup' && (
          <label className="field">
            <Icon name="badge" />
            <input
              type="text"
              placeholder="Display name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="nickname"
            />
          </label>
        )}
        <label className="field">
          <Icon name="mail" />
          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            required
          />
        </label>
        <label className="field">
          <Icon name="lock" />
          <input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            required
          />
        </label>
        {error && <div className="auth-error">{error}</div>}
        <button type="submit" className="btn btn--filled btn--block" disabled={busy}>
          {busy ? <span className="spinner" /> : <Icon name={mode === 'signin' ? 'login' : 'person_add'} />}
          {mode === 'signin' ? 'Sign in' : 'Create account'}
        </button>
      </form>

      <div className="oauth-list">
        {OAUTH.map((provider) => (
          <button
            key={provider.id}
            type="button"
            className="btn btn--outlined btn--block"
            disabled={busy}
            onClick={() => void oauth(provider.id)}
          >
            <ProviderLogo id={provider.id} />
            {provider.label}
          </button>
        ))}
      </div>
    </div>
  )
}
