import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import ProfileAvatar from '@/legacy/components/profile-avatar/profile-avatar'
import { useAccount } from '@/legacy/hooks/use-account'
import { useListenParty } from '@/legacy/hooks/use-listen-party'
import {
  clearListenPartyError,
  joinListenParty,
  leaveListenParty,
  listenPartyCanControl,
  listenPartyIsAdmin,
  setListenPartyAdmin,
  setListenPartyControl,
  startListenParty,
} from '@/legacy/lib/listen-party'
import { sendListenInvite } from '@/legacy/lib/pchat/invites'
import {
  normalizeListenInvite,
  takePendingListenInvite,
  type ListenMediaKind,
  type ListenPartyInvite,
} from '@/legacy/lib/social/listen-invite'
import { listFriends, type Friend } from '@/legacy/lib/social/api'
import './listen-party.css'

const HeadphonesIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2" strokeLinecap="round" />
    <rect x="3.4" y="13.2" width="4.2" height="6.6" rx="1.6" />
    <rect x="16.4" y="13.2" width="4.2" height="6.6" rx="1.6" />
  </svg>
)

export default function ListenPartyButton({ media }: { media: ListenMediaKind }) {
  const { user } = useAccount()
  const party = useListenParty()

  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [friends, setFriends] = useState<Friend[]>([])
  const [friendsState, setFriendsState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [sendingUid, setSendingUid] = useState('')
  const [invited, setInvited] = useState<Record<string, boolean>>({})

  const uid = user?.uid ?? ''
  const partyKey = party.meta ? `${party.meta.id}:${party.role ?? ''}` : ''
  const active = Boolean(party.role && party.meta)
  const isMusicParty = party.meta?.kind === 'music'
  const canManageParty = party.role === 'host' || (party.role === 'guest' && listenPartyIsAdmin(party))

  useEffect(() => {
    function joinPending(invite: ListenPartyInvite | null) {
      if (!invite || invite.media !== media) return false
      if (Date.now() >= invite.expiresAt) return false
      void joinListenParty(invite).catch(() => {})
      return true
    }

    joinPending(takePendingListenInvite(media))
    function onJoin(event: Event) {
      const invite = normalizeListenInvite((event as CustomEvent).detail)
      if (!invite || invite.media !== media) return
      event.preventDefault()
      joinPending(invite)
    }
    window.addEventListener('plu:listen-join', onJoin)
    return () => window.removeEventListener('plu:listen-join', onJoin)
  }, [media])

  useEffect(() => {
    if (party.error) setOpen(true)
  }, [party.error])

  useEffect(() => {
    setInvited({})
    setActionError('')
  }, [partyKey])

  useEffect(() => {
    if (!open || !uid || party.role === 'guest') return undefined
    let alive = true
    setFriendsState('loading')
    listFriends(uid)
      .then((list) => {
        if (!alive) return
        setFriends(list)
        setFriendsState('ready')
      })
      .catch(() => {
        if (!alive) return
        setFriends([])
        setFriendsState('error')
      })
    return () => {
      alive = false
    }
  }, [open, uid, party.role])

  useEffect(() => {
    if (!open) return undefined
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  })

  function close() {
    setOpen(false)
    setActionError('')
    clearListenPartyError()
  }

  async function start() {
    if (busy) return
    if (!user) {
      window.dispatchEvent(new Event('plu:open-account'))
      setOpen(false)
      return
    }
    setBusy(true)
    setActionError('')
    try {
      await startListenParty(media)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not start the party.')
    } finally {
      setBusy(false)
    }
  }

  async function inviteFriend(friend: Friend) {
    if (!user || !party.meta || party.role !== 'host' || sendingUid) return
    setSendingUid(friend.uid)
    setActionError('')
    try {
      await sendListenInvite({
        uid: user.uid,
        peerUid: friend.uid,
        partyId: party.meta.id,
        media: party.meta.kind,
        title: party.meta.title,
        expiresAt: party.meta.expiresAt,
      })
      setInvited((current) => ({ ...current, [friend.uid]: true }))
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not send that invite.')
    } finally {
      setSendingUid('')
    }
  }

  async function leave() {
    await leaveListenParty()
    setOpen(false)
    setActionError('')
  }

  return (
    <>
      <button
        type="button"
        className={`listen-party__trigger${active ? ' is-on' : ''}`}
        aria-label="Listen party"
        title="Listen party"
        onClick={() => {
          setActionError('')
          setOpen(true)
        }}
      >
        <HeadphonesIcon />
      </button>

      {open &&
        createPortal(
          <div
            className="listen-party__backdrop"
            role="presentation"
            onClick={close}
          >
            <div
              className="listen-party__dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="listen-party-title"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="listen-party__head">
                <div>
                  <h3 id="listen-party-title">listen party</h3>
                  <p>
                    {media === 'radio'
                      ? 'Tune members into the same station.'
                      : 'Play the same music with members.'}
                  </p>
                </div>
                <button
                  type="button"
                  className="listen-party__close"
                  aria-label="Close listen party"
                  onClick={close}
                >
                  ×
                </button>
              </div>

              {!party.role && (
                <>
                  <p className="listen-party__copy">
                    Everyone in the party hears the same track at the same time and keeps their own
                    volume. The host can let guests control playback and add songs to the queue.
                  </p>
                  {!user ? (
                    <div className="listen-party__actions">
                      <p className="listen-party__note">Sign in to start or join a listen party.</p>
                      <button
                        type="button"
                        className="listen-party__primary"
                        onClick={() => {
                          setOpen(false)
                          window.dispatchEvent(new Event('plu:open-account'))
                        }}
                      >
                        sign in
                      </button>
                    </div>
                  ) : (
                    <div className="listen-party__actions">
                      <button
                        type="button"
                        className="listen-party__primary"
                        disabled={busy}
                        onClick={() => void start()}
                      >
                        {busy
                          ? 'starting…'
                          : media === 'radio'
                            ? 'start a radio party'
                            : 'start a music party'}
                      </button>
                    </div>
                  )}
                  {actionError && <p className="listen-party__error">{actionError}</p>}
                  {party.error && <p className="listen-party__error">{party.error}</p>}
                </>
              )}

              {party.role && party.meta && (
                <>
                  <div className="listen-party__status">
                    <span className="listen-party__chip">
                      {party.role === 'host' ? 'hosting' : 'listening'}
                    </span>
                    <span className="listen-party__title-text">
                      {party.meta.title || (party.meta.kind === 'radio' ? 'Radio' : 'Music')}
                    </span>
                    <span className="listen-party__host">
                      {party.role === 'host'
                        ? 'You control playback.'
                        : `Hosted by ${party.meta.hostName}${
                            party.meta.hostHandle ? ` (@${party.meta.hostHandle})` : ''
                          }`}
                    </span>
                  </div>

                  {isMusicParty && (
                    <div className="listen-party__control">
                      <div className="listen-party__control-copy">
                        <p className="listen-party__label">who controls the music</p>
                        <p className="listen-party__note">
                          {canManageParty
                            ? 'Guests can play, skip, seek and add songs when control is on.'
                            : listenPartyCanControl(party)
                              ? 'You can control playback and add songs to the shared queue.'
                              : 'Only the host can control playback and add songs.'}
                        </p>
                      </div>
                      {canManageParty && (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={party.meta.allowControl}
                          className={`listen-party__toggle${party.meta.allowControl ? ' is-on' : ''}`}
                          onClick={() => void setListenPartyControl(!party.meta?.allowControl)}
                        >
                          <span className="listen-party__toggle-track" aria-hidden="true">
                            <span />
                          </span>
                          {party.meta.allowControl ? 'guests can control' : 'host only'}
                        </button>
                      )}
                    </div>
                  )}

                  {party.members.length > 0 && (
                    <div className="listen-party__members">
                      <p className="listen-party__label">listeners ({party.members.length})</p>
                      <div className="listen-party__member-list">
                        {party.members.map((member) => {
                          const isHost = member.uid === party.meta?.hostUid
                          return (
                            <span
                              key={member.uid}
                              className={`listen-party__member${member.admin ? ' is-admin' : ''}`}
                            >
                              <ProfileAvatar
                                photoUrl=""
                                name={member.name}
                                handle={member.handle}
                                size={22}
                              />
                              <span className="listen-party__member-name">{member.name}</span>
                              {isHost && <span className="listen-party__badge">host</span>}
                              {member.admin && !isHost && (
                                <span className="listen-party__badge">admin</span>
                              )}
                              {party.role === 'host' && !isHost && isMusicParty && (
                                <button
                                  type="button"
                                  className="listen-party__member-action"
                                  onClick={() => void setListenPartyAdmin(member.uid, !member.admin)}
                                >
                                  {member.admin ? 'remove admin' : 'make admin'}
                                </button>
                              )}
                            </span>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {party.role === 'host' && (
                    <div className="listen-party__invite">
                      <p className="listen-party__label">invite a member</p>
                      {friendsState === 'loading' && (
                        <p className="listen-party__note">Loading members…</p>
                      )}
                      {friendsState === 'error' && (
                        <p className="listen-party__error">Could not load your members.</p>
                      )}
                      {friendsState === 'ready' && friends.length === 0 && (
                        <p className="listen-party__note">
                          No members yet. Add someone on the Members page first.
                        </p>
                      )}
                      {friends.length > 0 && (
                        <div className="listen-party__friend-list">
                          {friends.map((friend) => {
                            const sent = Boolean(invited[friend.uid])
                            const sending = sendingUid === friend.uid
                            return (
                              <button
                                key={friend.uid}
                                type="button"
                                className={`listen-party__friend${sent ? ' is-sent' : ''}`}
                                disabled={sent || sending}
                                onClick={() => void inviteFriend(friend)}
                              >
                                <ProfileAvatar
                                  photoUrl={friend.photoUrl}
                                  name={friend.name}
                                  handle={friend.handle}
                                  size={28}
                                />
                                <span className="listen-party__friend-copy">
                                  <span className="listen-party__friend-name">
                                    {friend.name || friend.handle || 'Member'}
                                  </span>
                                  <span className="listen-party__friend-handle">@{friend.handle}</span>
                                </span>
                                <span className="listen-party__friend-state">
                                  {sent ? 'invited' : sending ? 'sending…' : 'invite'}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      )}
                      {actionError && <p className="listen-party__error">{actionError}</p>}
                    </div>
                  )}

                  {party.role === 'guest' && party.status === 'connecting' && (
                    <p className="listen-party__note">Joining the party…</p>
                  )}

                  {party.error && <p className="listen-party__error">{party.error}</p>}

                  <div className="listen-party__actions">
                    <button type="button" className="listen-party__ghost" onClick={() => void leave()}>
                      {party.role === 'host' ? 'end party' : 'leave party'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
