import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import Modal from '@/features/components/modal/modal'
import ProfileAvatar from '@/features/components/profile-avatar/profile-avatar'
import PresenceLine from '@/features/components/presence-line/presence-line'
import { usePresenceMap } from '@/features/hooks/use-presence'
import { loadAccount } from '@/features/lib/pchat/api'
import './profile-panel.css'

export type ProfileSeed = {
  uid: string
  handle: string
  name: string
  photoUrl?: string
  bio?: string
}

export default function ProfilePanel({
  profile,
  onClose,
  actions,
  note,
}: {
  profile: ProfileSeed
  onClose: () => void
  actions?: ReactNode
  note?: ReactNode
}) {
  const [loaded, setLoaded] = useState<{
    handle: string
    name: string
    photoUrl: string
    bio: string
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const presence = usePresenceMap([profile.uid])

  useEffect(() => {
    let alive = true
    setLoaded(null)
    setLoading(true)
    void loadAccount(profile.uid)
      .then((account) => {
        if (!alive) return
        if (account) {
          setLoaded({
            handle: account.handle,
            name: account.name,
            photoUrl: account.photoUrl ?? '',
            bio: account.bio ?? '',
          })
        }
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [profile.uid])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onClose])

  const handle = loaded?.handle ?? profile.handle
  const name = loaded?.name ?? profile.name
  const photoUrl = loaded?.photoUrl ?? profile.photoUrl ?? ''
  const bio = loaded ? loaded.bio : (profile.bio ?? '')
  const activity = presence[profile.uid]?.activity ?? null

  return createPortal(
    <Modal className="profile-panel" label={`${name || handle} profile`} onClose={onClose}>
      <div className="profile-panel__head">
        <span className="profile-panel__title">profile</span>
        <button type="button" className="profile-panel__close" aria-label="Close profile" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="profile-panel__body">
        <div className="profile-panel__hero">
          <span className="profile-panel__avatar">
            <ProfileAvatar photoUrl={photoUrl} name={name} handle={handle} fill />
          </span>
          <div className="profile-panel__identity">
            <h2>{name || handle}</h2>
            <p className="profile-panel__handle">@{handle}</p>
            <PresenceLine activity={activity} className="profile-panel__presence" />
          </div>
        </div>

        <div className="profile-panel__bio">
          <span className="profile-panel__label">bio</span>
          {loading ? (
            <p className="profile-panel__bio-text is-muted">Loading…</p>
          ) : bio ? (
            <p className="profile-panel__bio-text">{bio}</p>
          ) : (
            <p className="profile-panel__bio-text is-muted">No bio yet.</p>
          )}
        </div>

        {actions && <div className="profile-panel__actions">{actions}</div>}
        {note && <div className="profile-panel__note">{note}</div>}

        <p className="profile-panel__privacy">Only signed-in Plutonium users can see profiles.</p>
      </div>
    </Modal>,
    document.body,
  )
}
