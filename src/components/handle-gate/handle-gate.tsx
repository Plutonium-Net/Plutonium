import { useEffect, useState, type FormEvent } from 'react'
import { createPathDoc, getPathDoc } from '@/lib/cloud-store'
import { invalidateAccount } from '@/lib/pchat/api'
import { ensureChatIdentity } from '@/lib/pchat/identity'
import { ensureDirectoryEntry } from '@/lib/social/api'
import { useAccount } from '@/hooks/use-account'
import './handle-gate.css'

const HANDLE_RE = /^[a-z0-9_.]{3,20}$/

// Remembered for the session so a claimed handle never flashes the gate again.
let claimed: string | null = null

// Console helper for testing: `pluHandleGate()` shows the gate even when the
// account already has a handle, `pluHandleGate(false)` hides it again.
let forced = false
const watchers = new Set<() => void>()

export function forceHandleGate(value = true) {
  forced = Boolean(value)
  console.info(
    forced
      ? '[handle-gate] preview mode on — run pluHandleGate(false) to hide it again.'
      : '[handle-gate] preview mode off.',
  )
  watchers.forEach((fn) => fn())
}

declare global {
  interface Window {
    pluHandleGate?: (value?: boolean) => void
  }
}

if (typeof window !== 'undefined') {
  window.pluHandleGate = forceHandleGate
}

export default function HandleGate() {
  const { user } = useAccount()
  const [needed, setNeeded] = useState(false)
  const [handle, setHandle] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [, bump] = useState(0)

  useEffect(() => {
    const fn = () => bump((value) => value + 1)
    watchers.add(fn)
    return () => {
      watchers.delete(fn)
    }
  }, [])

  useEffect(() => {
    if (!user) {
      setNeeded(false)
      return
    }
    if (claimed === user.uid) {
      setNeeded(false)
      return
    }

    let live = true
    void getPathDoc(`accounts/${user.uid}`)
      .then((account) => {
        if (!live) return
        console.info(
          account
            ? `[handle-gate] accounts/${user.uid} exists as @${String(account.handle)}`
            : `[handle-gate] accounts/${user.uid} has no record — a handle is needed`,
        )
        setNeeded(!account)
        if (!account) {
          setName((current) => current || user.displayName || '')
        } else if (typeof account.handle === 'string' && account.handle) {
          // Existing accounts get a public list entry (listed by default).
          void ensureDirectoryEntry({
            uid: user.uid,
            handle: account.handle,
            name: typeof account.name === 'string' ? account.name : '',
            photoUrl: typeof account.photoUrl === 'string' ? account.photoUrl : '',
            bio: typeof account.bio === 'string' ? account.bio : '',
          }).catch((err) => console.warn('[handle-gate] could not update public user list:', err))
        }
      })
      .catch((err: unknown) => {
        // If the record cannot be read at all (rules not deployed, offline),
        // fail open: never lock someone out of the site over this.
        console.warn('[handle-gate] could not check handle:', err)
      })

    return () => {
      live = false
    }
  }, [user])

  if (!user || (!needed && !forced)) return null

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !user) return
    if (!needed) {
      // Forced preview on an account that already has a handle: look, do not
      // burn a handle id by pretending to claim one.
      setError('Preview only — this account already has a handle.')
      return
    }

    const clean = handle.trim().replace(/^@+/, '').toLowerCase()
    const display = name.trim()
    setError('')

    if (!HANDLE_RE.test(clean)) {
      setError('Handles are 3–20 characters: a–z, 0–9, underscore and dot.')
      return
    }
    if (!display) {
      setError('Add a name people will recognise.')
      return
    }

    setBusy(true)
    try {
      const existing = await getPathDoc(`handles/${clean}`)
      if (existing && existing.uid !== user.uid) {
        setError(`@${clean} is already taken.`)
        return
      }

      // A handle can be left behind by an interrupted attempt; it is still
      // ours by ownership, so only create it when it is missing.
      if (!existing) {
        const record = await createPathDoc(`handles/${clean}`, { uid: user.uid, createdAt: Date.now() })
        if (!record.ok) {
          setError(record.exists ? `@${clean} is already taken.` : 'Could not claim that handle. Try again.')
          return
        }
      }

      const account = await createPathDoc(`accounts/${user.uid}`, {
        handle: clean,
        name: display,
        updatedAt: Date.now(),
      })
      if (!account.ok) {
        setError('That handle was claimed, but your account record failed. Try again.')
        return
      }
      invalidateAccount(user.uid)

      // pChat keys come with the handle. A failure here must not hold up the
      // claim; chat and friends will finish setting up the keys on load.
      try {
        await ensureChatIdentity(user.uid)
      } catch (err) {
        console.warn('[handle-gate] could not create chat keys:', err)
      }

      try {
        await ensureDirectoryEntry({ uid: user.uid, handle: clean, name: display })
      } catch (err) {
        console.warn('[handle-gate] could not create public user list entry:', err)
      }

      claimed = user.uid
      setNeeded(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not claim that handle.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="handle-gate" role="presentation">
      <div className="handle-gate__panel" role="dialog" aria-modal="true" aria-labelledby="handle-gate-title">
        <p className="handle-gate__eyebrow">One step left</p>
        <h2 className="handle-gate__title" id="handle-gate-title">
          Claim your @handle
        </h2>
        <p className="handle-gate__body">
          Your handle is how people find and add you on Plutonium, and it is how chat requests reach you. It is
          attached to this account and cannot be changed later.
        </p>

        <form className="handle-gate__form" onSubmit={submit} noValidate>
          <label className="handle-gate__field">
            <span>Handle</span>
            <input
              autoFocus
              className="handle-gate__input"
              type="text"
              inputMode="text"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={20}
              value={handle}
              placeholder="yourname"
              onChange={(event) => setHandle(event.target.value.replace(/^@+/, ''))}
            />
          </label>

          <label className="handle-gate__field">
            <span>Display name</span>
            <input
              className="handle-gate__input"
              type="text"
              autoComplete="name"
              maxLength={32}
              value={name}
              placeholder="Your name"
              onChange={(event) => setName(event.target.value)}
            />
          </label>

          {error && (
            <p className="handle-gate__error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="handle-gate__submit" disabled={busy}>
            {busy ? 'Claiming…' : 'Claim handle'}
          </button>
        </form>

        {forced && !needed && (
          <p className="handle-gate__preview">Preview mode — this account already has a handle.</p>
        )}

        <p className="handle-gate__note">
          Your handle and display name are visible to other signed-in people so they can add you. Nothing else is
          shared.
        </p>
      </div>
    </div>
  )
}
