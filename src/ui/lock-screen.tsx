import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import Icon from '@/ui/icon'
import AuthPanel from '@/ui/auth-panel'
import ProfileAvatar from '@/features/components/profile-avatar/profile-avatar'
import { useAccount } from '@/hooks/use-account'
import { useProfilePhoto } from '@/hooks/use-profile-photo'
import { signInWithEmail, signInWithOAuth, type OAuthProvider } from '@/lib/cloud-store'
import ProviderLogo from '@/ui/provider-logo'
import partnerMark from '@/assets/partner-wordmark.png'
import { useScheme } from '@/lib/scheme'
import { useLockPin } from '@/lib/lock-pin'
import { verifyAccountViaExtension } from '@/features/lib/clips/capture'
import { wallpaperSrc, wallpaperVideo } from '@/shell/wallpaper'
import { getWallpaperEngineState, subscribeWallpaperEngine } from '@/lib/wallpaper-engine'
import { requestTutorial } from '@/lib/tutorial'

const BOOT_MS = 1500
const LEAVE_MS = 420
const VERIFY: { id: OAuthProvider; label: string }[] = [
  { id: 'google', label: 'Verify with Google' },
  { id: 'github', label: 'Verify with GitHub' },
  { id: 'chirp', label: 'Verify with Chirp' },
]

/* The lock screen covers the desktop on every fresh load. First it plays a
   short boot animation, then it shows the wallpaper and one centred panel:
   the signed-in user with a password field and a log out button, or the
   sign-in options when nobody is signed in. */
export default function LockScreen({
  onUnlock,
  onLeaving,
}: {
  onUnlock: () => void
  /* Called when the exit animation starts, so the desktop can zoom in with it. */
  onLeaving?: () => void
}) {
  const { user, signOut } = useAccount()
  const { photo } = useProfilePhoto(user)
  const scheme = useScheme()
  const engine = useSyncExternalStore(subscribeWallpaperEngine, getWallpaperEngineState, getWallpaperEngineState)
  const pin = useLockPin()
  const [ready, setReady] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [extensionVerified, setExtensionVerified] = useState(false)
  const leaveTimer = useRef(0)

  useEffect(() => {
    const root = document.documentElement
    const calm =
      root.dataset.motion === 'off' ||
      root.dataset.eco === 'on' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (calm) {
      setReady(true)
      return
    }
    const timer = window.setTimeout(() => setReady(true), BOOT_MS)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    setPassword('')
    setError(null)
  }, [user?.uid])

  /* With the Plutonium Clip extension installed and this site's account bound
     to it, the extension confirms the signed-in account on its own. */
  useEffect(() => {
    setExtensionVerified(false)
    if (!user?.uid || !ready) return
    let cancelled = false
    void verifyAccountViaExtension(user.uid).then((ok) => {
      if (!cancelled) setExtensionVerified(ok)
    })
    return () => {
      cancelled = true
    }
  }, [user?.uid, ready])

  useEffect(() => () => window.clearTimeout(leaveTimer.current), [])

  /* Play the exit animation, then let the desktop come through. */
  function leave() {
    if (leaving) return
    const root = document.documentElement
    const calm =
      root.dataset.motion === 'off' ||
      root.dataset.eco === 'on' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (calm) {
      onUnlock()
      return
    }
    setLeaving(true)
    onLeaving?.()
    window.clearTimeout(leaveTimer.current)
    leaveTimer.current = window.setTimeout(onUnlock, LEAVE_MS)
  }

  /* Guests get the guided tour the first time they open the desktop. */
  function enterAsGuest() {
    requestTutorial('guest')
    leave()
  }

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError(null)
    /* A custom PIN unlocks the desktop too, when the user has set one. */
    const entry = password.trim()
    if (pin && entry === pin) {
      setPassword('')
      leave()
      return
    }
    /* The desktop unlocks only after a password check. Accounts without a
       password use one of the verify buttons below. */
    if (!entry) {
      setError(pin ? 'Enter your password or PIN to unlock.' : 'Enter your password to unlock.')
      return
    }
    if (!user?.email) {
      setError('This account has no password. Use a verify button below.')
      return
    }
    setBusy(true)
    try {
      await signInWithEmail(user.email, password)
    } catch {
      setError('That password is not correct.')
      setBusy(false)
      return
    }
    setBusy(false)
    setPassword('')
    leave()
  }

  async function verify(provider: OAuthProvider) {
    if (busy || !user) return
    setError(null)
    setBusy(true)
    try {
      const signed = await signInWithOAuth(provider)
      if (signed.uid !== user.uid) {
        signOut()
        setError('That account does not match this lock screen.')
        setBusy(false)
        return
      }
      setBusy(false)
      leave()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.')
      setBusy(false)
    }
  }

  function logout() {
    signOut()
    setPassword('')
    setError(null)
  }

  const display = user ? user.displayName || user.email : ''

  return (
    <div
      className={`lock${ready ? ' is-ready' : ''}${leaving ? ' is-leaving' : ''}`}
      role="dialog"
      aria-label="Lock screen"
    >
      {/* Boot and lock screen use the Wallpaper Engine wallpaper when one is set. */}
      {engine.wallpaperUrl ? (
        <img className="lock__bg" src={engine.wallpaperUrl} alt="" draggable={false} />
      ) : wallpaperVideo(scheme) ? (
        <video className="lock__bg" src={wallpaperVideo(scheme) ?? undefined} autoPlay muted loop playsInline />
      ) : (
        <img className="lock__bg" src={wallpaperSrc(scheme)} alt="" draggable={false} />
      )}
      <div className="lock__shade" aria-hidden="true" />

      <div className="lock__boot" aria-hidden={ready}>
        <img className="lock__boot-wordmark" src="/plutonium-logo.png" alt="Plutonium" draggable={false} />
        <div className="lock__boot-bar">
          <i />
          <span className="lock__boot-icon" aria-hidden="true">
            <Icon name="rocket_launch" />
          </span>
        </div>
        <div className="lock__boot-text">
          <span className="lock__boot-loading">Starting desktop…</span>
          <span className="lock__boot-loaded">Loaded</span>
        </div>
      </div>

      {ready && (
        <div className="lock__foot">
          <span className="lock__affil">Affiliated with</span>
          <a
            className="lock__partner-link"
            href="https://chirp0.com"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Chirp (opens in a new tab)"
            title="chirp0.com"
          >
            <img className="lock__partner-mark" src={partnerMark} alt="Chirp" draggable={false} />
          </a>
        </div>
      )}

      {ready && (
        <div className="lock__panel glass-strong">
          {user ? (
            <div className="lock-user">
              <div className="lock-user__avatar">
                <ProfileAvatar photoUrl={photo} name={display} fill />
              </div>
              <div className="lock-user__name">{display}</div>
              {user.email && <div className="lock-user__mail">{user.email}</div>}

              {extensionVerified && (
                <button
                  type="button"
                  className="btn btn--filled btn--block lock-user__ext"
                  disabled={busy}
                  onClick={leave}
                >
                  <Icon name="verified" />
                  Verified VIA Extension. Proceed.
                </button>
              )}

              {!extensionVerified && (
                <form className="lock-user__form" onSubmit={unlock}>
                  <label className="field">
                    <Icon name="lock" />
                    <input
                      type="password"
                      placeholder={pin ? 'Password or PIN' : 'Password'}
                      value={password}
                      autoComplete="current-password"
                      autoFocus
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  </label>
                  {error && <div className="lock-user__error">{error}</div>}
                  <button type="submit" className="btn btn--filled btn--block" disabled={busy}>
                    {busy ? <span className="spinner" /> : <Icon name="lock_open" />}
                    Unlock
                  </button>
                </form>
              )}
              <div className="lock-user__or">or verify with</div>
              <div className="lock-user__verify">
                {VERIFY.map((provider) => (
                  <button
                    key={provider.id}
                    type="button"
                    className="btn btn--outlined lock-user__verify-btn"
                    disabled={busy}
                    aria-label={provider.label}
                    title={provider.label}
                    onClick={() => void verify(provider.id)}
                  >
                    <ProviderLogo id={provider.id} />
                  </button>
                ))}
              </div>
              {!pin && (
                <div className="lock-user__tip">
                  <Icon name="lightbulb" />
                  Tip: you can set a custom PIN in Settings.
                </div>
              )}
              <button type="button" className="btn btn--outlined btn--block lock-user__logout" onClick={logout} disabled={busy}>
                <Icon name="logout" />
                Log out
              </button>
              <button type="button" className="btn btn--outlined btn--block lock-guest" onClick={enterAsGuest} disabled={busy}>
                <Icon name="person" />
                Continue as guest
              </button>
            </div>
          ) : (
            <div className="lock-auth">
              <div className="lock-auth__head">
                <img src="/icon-white.png" alt="" width={34} height={34} draggable={false} />
                <div>
                  <div className="lock-auth__title">Welcome to Plutonium</div>
                  <div className="lock-auth__sub">Sign in to continue to your desktop.</div>
                </div>
              </div>
              <AuthPanel onDone={leave} />
              <div className="lock-guest__or">or</div>
              <button type="button" className="btn btn--outlined btn--block lock-guest" onClick={enterAsGuest}>
                <Icon name="person" />
                Continue as guest
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
