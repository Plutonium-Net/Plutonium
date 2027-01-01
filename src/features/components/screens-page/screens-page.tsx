import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react'
import { onAuthChange } from '@/lib/cloud-store'
import { pushToast } from '@/lib/toast'
import { getAdminVerified, subscribeAdmin } from '@/features/lib/admin'
import { turnAdsOff } from '@/features/lib/ads'
import { subscribeOpenClients } from '@/features/lib/sounds/remote'
import { listFriends, type Friend } from '@/features/lib/social/api'
import { fileToScreenImage, sendScreenToClient } from '@/features/lib/screens/remote'
import './screens-page.css'

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong'
}

/*
 * Admin screens: a verified admin shows one image on an open friend's client.
 * The friend's screen covers itself with the image and the friend can disable it.
 */
export default function ScreensPage() {
  const verified = useSyncExternalStore(subscribeAdmin, getAdminVerified, getAdminVerified)
  const [signedIn, setSignedIn] = useState(false)
  const [password, setPassword] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [friends, setFriends] = useState<Friend[]>([])
  const [targetUid, setTargetUid] = useState('')
  const [openFriends, setOpenFriends] = useState<Set<string>>(new Set())
  const [imageUrl, setImageUrl] = useState('')
  const [imageLink, setImageLink] = useState('')
  const [reading, setReading] = useState(false)
  const [sending, setSending] = useState(false)
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const targetFriend = targetUid ? friends.find((friend) => friend.uid === targetUid) ?? null : null

  useEffect(() => {
    let alive = true
    let run = 0
    const stop = onAuthChange((user) => {
      const current = ++run
      setSignedIn(Boolean(user))
      setFriends([])
      setTargetUid('')
      setNote(null)
      if (!user) return
      listFriends(user.uid)
        .then((list) => {
          if (alive && current === run) setFriends(list)
        })
        .catch(() => {})
    })
    return () => {
      alive = false
      stop()
    }
  }, [])

  useEffect(() => {
    return subscribeOpenClients(
      friends.map((friend) => friend.uid),
      setOpenFriends,
    )
  }, [friends])

  async function verify(event: FormEvent) {
    event.preventDefault()
    if (!password || verifying) return
    setVerifying(true)
    setNote(null)
    try {
      await turnAdsOff(password)
      setPassword('')
      setNote({ kind: 'ok', text: 'Admin verified. Ad screens are also off for this account.' })
    } catch (error) {
      setNote({ kind: 'error', text: message(error) })
    } finally {
      setVerifying(false)
    }
  }

  async function pickFile(file: File | null) {
    if (!file) return
    setReading(true)
    setNote(null)
    try {
      setImageUrl(await fileToScreenImage(file))
      setImageLink('')
    } catch (error) {
      setNote({ kind: 'error', text: message(error) })
    } finally {
      setReading(false)
    }
  }

  async function send() {
    if (!targetFriend || sending) return
    const source = imageUrl || imageLink.trim()
    if (!source) {
      setNote({ kind: 'error', text: 'Pick an image first.' })
      return
    }
    setSending(true)
    setNote(null)
    try {
      await sendScreenToClient(targetFriend.uid, source)
      pushToast(`Sent an image to @${targetFriend.handle || targetFriend.name}`, 'image')
      setNote({ kind: 'ok', text: `Sent to @${targetFriend.handle || targetFriend.name}.` })
    } catch (error) {
      setNote({ kind: 'error', text: message(error) })
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="screens-page">
      <div className="screens-page__head">
        <h1>Admin screens</h1>
        <p>Show one image full screen on a friend&apos;s open Plutonium client. They can disable it at any time.</p>
      </div>

      {note && (
        <p className={`screens-page__note screens-page__note--${note.kind}`} role="status">
          {note.text}
        </p>
      )}

      {!signedIn && <p className="screens-page__muted">Sign in to use admin screens.</p>}

      {signedIn && !verified && (
        <form className="screens-page__verify" onSubmit={verify}>
          <label className="screens-page__label" htmlFor="screens-admin-password">
            Admin password
          </label>
          <p className="screens-page__muted">
            Enter the admin password to verify this client as an administrator. This also turns off ad
            screens for your account.
          </p>
          <div className="screens-page__row">
            <input
              id="screens-admin-password"
              className="screens-page__input"
              type="password"
              autoComplete="off"
              placeholder="Admin password"
              value={password}
              disabled={verifying}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button type="submit" className="screens-page__button" disabled={verifying || !password}>
              {verifying ? 'Checking…' : 'Verify'}
            </button>
          </div>
        </form>
      )}

      {signedIn && verified && (
        <div className="screens-page__body">
          <section className="screens-page__panel">
            <h2 className="screens-page__label">Show on</h2>
            {friends.length === 0 && (
              <p className="screens-page__muted">No friends yet. Add a friend in Social first.</p>
            )}
            <div className="screens-page__friends">
              {friends.map((friend) => {
                const online = openFriends.has(friend.uid)
                return (
                  <button
                    key={friend.uid}
                    type="button"
                    className={`screens-page__friend${targetUid === friend.uid ? ' is-active' : ''}`}
                    title={`Show on @${friend.handle || friend.name}${online ? '' : ' (client not detected)'}`}
                    onClick={() => setTargetUid(friend.uid)}
                  >
                    <span className="screens-page__friend-name">{friend.name || friend.handle}</span>
                    <span className={`screens-page__dot${online ? ' is-online' : ''}`} aria-hidden="true" />
                  </button>
                )
              })}
            </div>
          </section>

          <section className="screens-page__panel">
            <h2 className="screens-page__label">Image</h2>
            <div className="screens-page__row">
              <input
                className="screens-page__file"
                type="file"
                accept="image/*"
                aria-label="Pick an image file"
                disabled={reading || sending}
                onChange={(event) => void pickFile(event.target.files?.[0] ?? null)}
              />
            </div>
            <p className="screens-page__muted">Or paste an image link.</p>
            <div className="screens-page__row">
              <input
                className="screens-page__input"
                type="url"
                inputMode="url"
                placeholder="https://example.com/image.png"
                aria-label="Image link"
                value={imageLink}
                disabled={reading || sending}
                onChange={(event) => {
                  setImageLink(event.target.value)
                  if (event.target.value.trim()) setImageUrl('')
                }}
              />
            </div>
            {(imageUrl || imageLink.trim()) && (
              <div className="screens-page__preview">
                <img src={imageUrl || imageLink.trim()} alt="Image to show" draggable={false} />
              </div>
            )}
            <div className="screens-page__row">
              <button
                type="button"
                className="screens-page__button"
                disabled={!targetFriend || sending || reading || (!imageUrl && !imageLink.trim())}
                onClick={() => void send()}
              >
                {sending
                  ? 'Sending…'
                  : targetFriend
                    ? `Show on @${targetFriend.handle || targetFriend.name}`
                    : 'Pick a friend'}
              </button>
            </div>
            {reading && <p className="screens-page__muted">Reading the image…</p>}
          </section>
        </div>
      )}
    </div>
  )
}
