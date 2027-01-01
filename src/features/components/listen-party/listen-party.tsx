import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '@/ui/icon'
import Switch from '@/ui/switch'
import ProfileAvatar from '@/features/components/profile-avatar/profile-avatar'
import { useAccount } from '@/features/hooks/use-account'
import { useListenParty } from '@/features/hooks/use-listen-party'
import {
  clearListenPartyError,
  joinListenParty,
  leaveListenParty,
  listenPartyCanControl,
  listenPartyIsAdmin,
  setListenPartyAdmin,
  setListenPartyControl,
  startListenParty,
} from '@/features/lib/listen-party'
import { sendListenInvite } from '@/features/lib/pchat/invites'
import {
  normalizeListenInvite,
  takePendingListenInvite,
  type ListenMediaKind,
  type ListenPartyInvite,
} from '@/features/lib/social/listen-invite'
import { listFriends, type Friend } from '@/features/lib/social/api'
import './listen-party.css'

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
        <Icon name="headphones" />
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
                <span className="listen-party__head-icon" aria-hidden="true">
                  <Icon name="headphones" />
                </span>
                <div className="listen-party__head-copy">
                  <h3 id="listen-party-title">Listen party</h3>
                  <p>
                    {media === 'radio'
                      ? 'Tune members into the same station.'
                      : 'Play the same music with members.'}
                  </p>
                </div>
                <button
                  type="button"
                  className="icon-btn listen-party__close"
                  aria-label="Close listen party"
                  onClick={close}
                >
                  <Icon name="close" />
                </button>
              </div>

              {!party.role && (
                <>
                  <p className="listen-party__copy">
                    Everyone in the party hears the same track at the same time and keeps their own
                    volume. The host can let guests control playback and add songs to the queue.
                  </p>
                  {!user ? (
                    <>
                      <p className="listen-party__note">Sign in to start or join a listen party.</p>
                      <div className="listen-party__actions">
                        <button
                          type="button"
                          className="btn btn--filled listen-party__wide"
                          onClick={() => {
                            setOpen(false)
                            window.dispatchEvent(new Event('plu:open-account'))
                          }}
                        >
                          <Icon name="login" />
                          Sign in
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="listen-party__actions">
                      <button
                        type="button"
                        className="btn btn--filled listen-party__wide"
                        disabled={busy}
                        onClick={() => void start()}
                      >
                        <Icon name="headphones" />
                        {busy
                          ? 'Starting…'
                          : media === 'radio'
                            ? 'Start a radio party'
                            : 'Start a music party'}
                      </button>
                    </div>
                  )}
                  {actionError && (
                    <p className="listen-party__error" role="alert">
                      {actionError}
                    </p>
                  )}
                  {party.error && (
                    <p className="listen-party__error" role="alert">
                      {party.error}
                    </p>
                  )}
                </>
              )}

              {party.role && party.meta && (
                <>
                  <div className="listen-party__status">
                    <div className="listen-party__status-top">
                      <span className="listen-party__chip">
                        <Icon name={party.role === 'host' ? 'star' : 'headphones'} />
                        {party.role === 'host' ? 'Hosting' : 'Listening'}
                      </span>
                      <span className="listen-party__title-text">
                        {party.meta.title || (party.meta.kind === 'radio' ? 'Radio' : 'Music')}
                      </span>
                    </div>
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
                        <p className="listen-party__label">Who controls the music</p>
                        <p className="listen-party__note">
                          {canManageParty
                            ? 'Guests can play, skip, seek and add songs when control is on.'
                            : listenPartyCanControl(party)
                              ? 'You can control playback and add songs to the shared queue.'
                              : 'Only the host can control playback and add songs.'}
                        </p>
                      </div>
                      {canManageParty && (
                        <Switch
                          label="Guests can control playback"
                          checked={party.meta.allowControl}
                          onChange={(next) => void setListenPartyControl(next)}
                        />
                      )}
                    </div>
                  )}

                  {party.members.length > 0 && (
                    <div className="listen-party__members">
                      <p className="listen-party__label">Listeners ({party.members.length})</p>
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
                                size={16}
                              />
                              <span className="listen-party__member-name">{member.name}</span>
                              {isHost && <span className="listen-party__badge">Host</span>}
                              {member.admin && !isHost && (
                                <span className="listen-party__badge">Admin</span>
                              )}
                              {party.role === 'host' && !isHost && isMusicParty && (
                                <button
                                  type="button"
                                  className="listen-party__member-action"
                                  onClick={() => void setListenPartyAdmin(member.uid, !member.admin)}
                                >
                                  {member.admin ? 'Remove admin' : 'Make admin'}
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
                      <p className="listen-party__label">Invite a member</p>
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
                                  size={22}
                                />
                                <span className="listen-party__friend-copy">
                                  <span className="listen-party__friend-name">
                                    {friend.name || friend.handle || 'Member'}
                                  </span>
                                  <span className="listen-party__friend-handle">@{friend.handle}</span>
                                </span>
                                <span className="listen-party__friend-state">
                                  <Icon name={sent ? 'check' : 'send'} />
                                  {sent ? 'Invited' : sending ? 'Sending…' : 'Invite'}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      )}
                      {actionError && (
                        <p className="listen-party__error" role="alert">
                          {actionError}
                        </p>
                      )}
                    </div>
                  )}

                  {party.role === 'guest' && party.status === 'connecting' && (
                    <p className="listen-party__note">Joining the party…</p>
                  )}

                  {party.error && (
                    <p className="listen-party__error" role="alert">
                      {party.error}
                    </p>
                  )}

                  <div className="listen-party__actions listen-party__actions--end">
                    <button
                      type="button"
                      className="btn btn--outlined"
                      onClick={() => void leave()}
                    >
                      {party.role === 'host' ? 'End party' : 'Leave party'}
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
