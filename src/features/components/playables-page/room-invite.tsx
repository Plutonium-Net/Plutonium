import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import ProfileAvatar from '@/features/components/profile-avatar/profile-avatar'
import { useAccount } from '@/features/hooks/use-account'
import { sendPlayablesInvite } from '@/features/lib/pchat/invites'
import type { RoomGame } from '@/features/lib/playables/rooms'
import { listFriends, type Friend } from '@/features/lib/social/api'
import { PLAYABLES_INVITE_TTL_MS } from '@/features/lib/social/playables-invite'

export default function RoomInvite({
  game,
  gameName,
  roomCode,
}: {
  game: RoomGame
  gameName: string
  roomCode: string
}) {
  const { user } = useAccount()
  const uid = user?.uid ?? ''

  const [open, setOpen] = useState(false)
  const [friends, setFriends] = useState<Friend[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [sendingUid, setSendingUid] = useState('')
  const [invited, setInvited] = useState<Record<string, boolean>>({})

  useEffect(() => {
    setInvited({})
    setError('')
  }, [roomCode])

  useEffect(() => {
    if (!open) return undefined
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !sendingUid) setOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, sendingUid])

  useEffect(() => {
    if (!open) return undefined
    if (!uid) {
      setFriends([])
      setLoading(false)
      setError('Sign in to invite a member.')
      return undefined
    }
    let alive = true
    setLoading(true)
    setError('')
    listFriends(uid)
      .then((list) => {
        if (!alive) return
        setFriends(list)
      })
      .catch((err: unknown) => {
        if (!alive) return
        setFriends([])
        setError(err instanceof Error ? err.message : 'Could not load your members.')
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [open, uid])

  async function inviteFriend(friend: Friend) {
    if (!user || sendingUid) return
    setSendingUid(friend.uid)
    setError('')
    try {
      await sendPlayablesInvite({
        uid: user.uid,
        peerUid: friend.uid,
        game,
        roomCode,
        expiresAt: Date.now() + PLAYABLES_INVITE_TTL_MS,
      })
      setInvited((current) => ({ ...current, [friend.uid]: true }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send that invite.')
    } finally {
      setSendingUid('')
    }
  }

  return (
    <>
      <button type="button" className="ply-btn" onClick={() => setOpen(true)}>
        Invite member
      </button>

      {open &&
        createPortal(
          <div
            className="playables-invite__backdrop"
            role="presentation"
            onClick={() => {
              if (!sendingUid) setOpen(false)
            }}
          >
            <div
              className="playables-invite__dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="playables-invite-title"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="playables-invite__head">
                <div>
                  <h3 id="playables-invite-title">Invite a member</h3>
                  <p>
                    Choose a member to join your {gameName} room <strong>{roomCode}</strong>.
                  </p>
                </div>
                <button
                  type="button"
                  className="playables-invite__close"
                  aria-label="Close invite list"
                  disabled={Boolean(sendingUid)}
                  onClick={() => setOpen(false)}
                >
                  ×
                </button>
              </div>

              {error && <p className="playables-invite__error">{error}</p>}

              <div className="playables-invite__list">
                {loading ? (
                  <div className="playables-invite__loading" role="status" aria-label="Loading members">
                    <img
                      className="playables-invite__spinner"
                      src="/spinner.svg"
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                    />
                  </div>
                ) : friends.length === 0 ? (
                  <p className="playables-invite__note">
                    No members yet. Add someone from the Members page first.
                  </p>
                ) : (
                  friends.map((friend) => {
                    const sent = Boolean(invited[friend.uid])
                    const sending = sendingUid === friend.uid
                    return (
                      <button
                        key={friend.uid}
                        type="button"
                        className={`playables-invite__friend${sent ? ' is-sent' : ''}`}
                        disabled={sent || Boolean(sendingUid)}
                        onClick={() => void inviteFriend(friend)}
                      >
                        <ProfileAvatar
                          photoUrl={friend.photoUrl}
                          name={friend.name}
                          handle={friend.handle}
                          size={32}
                        />
                        <span className="playables-invite__friend-copy">
                          <span className="playables-invite__friend-name">
                            {friend.name || friend.handle || 'Member'}
                          </span>
                          <span className="playables-invite__friend-handle">@{friend.handle}</span>
                        </span>
                        <span className="playables-invite__friend-state">
                          {sent ? 'Invited' : sending ? 'Sending…' : 'Invite'}
                        </span>
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
