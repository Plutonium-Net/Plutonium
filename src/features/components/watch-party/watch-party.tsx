import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '@/ui/icon'
import ProfileAvatar from '@/features/components/profile-avatar/profile-avatar'
import { useAccount } from '@/features/hooks/use-account'
import { useWatchParty } from '@/features/hooks/use-watch-party'
import {
  clearWatchPartyError,
  hostStartTogether,
  joinWatchParty,
  leaveWatchParty,
  startWatchParty,
  watchPartyLocalStart,
} from '@/features/lib/watch-party'
import { sendListenInvite } from '@/features/lib/pchat/invites'
import {
  normalizeListenInvite,
  takePendingListenInvite,
  type ListenPartyInvite,
} from '@/features/lib/social/listen-invite'
import { listFriends, type Friend } from '@/features/lib/social/api'
import type { MediaDetails, MediaItem } from '@/features/lib/media'
import './watch-party.css'

/* Watch party dialog: start a party for the previewed title, invite members,
   and give everyone the same synced start moment. Playback stays inside the
   player frame on each device. */
export default function WatchPartyButton({
  item,
  season,
  episode,
}: {
  item: MediaItem | MediaDetails | null
  season: number
  episode: number
}) {
  const { user } = useAccount()
  const party = useWatchParty()

  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [starting, setStarting] = useState(false)
  const [actionError, setActionError] = useState('')
  const [friends, setFriends] = useState<Friend[]>([])
  const [friendsState, setFriendsState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [sendingUid, setSendingUid] = useState('')
  const [invited, setInvited] = useState<Record<string, boolean>>({})
  const [now, setNow] = useState(() => Date.now())

  const uid = user?.uid ?? ''
  const partyKey = party.meta ? `${party.meta.id}:${party.role ?? ''}` : ''
  const active = Boolean(party.role && party.meta)
  const isHost = party.role === 'host'
  const localStart = watchPartyLocalStart(party.state)
  const counting = active && localStart !== null && localStart > now
  const startSeconds = counting ? Math.max(0, Math.ceil((localStart - now) / 1000)) : 0

  useEffect(() => {
    function joinPending(invite: ListenPartyInvite | null) {
      if (!invite || invite.media !== 'watch') return false
      if (Date.now() >= invite.expiresAt) return false
      void joinWatchParty(invite).catch(() => {})
      return true
    }

    joinPending(takePendingListenInvite('watch'))
    function onJoin(event: Event) {
      const invite = normalizeListenInvite((event as CustomEvent).detail)
      if (!invite || invite.media !== 'watch') return
      event.preventDefault()
      joinPending(invite)
    }
    window.addEventListener('plu:listen-join', onJoin)
    return () => window.removeEventListener('plu:listen-join', onJoin)
  }, [])

  useEffect(() => {
    if (party.error) setOpen(true)
  }, [party.error])

  useEffect(() => {
    setInvited({})
    setActionError('')
  }, [partyKey])

  useEffect(() => {
    if (!open || !uid || party.role === 'guest' || !active) return undefined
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
  }, [open, uid, party.role, active])

  useEffect(() => {
    if (!counting) return undefined
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [counting])

  useEffect(() => {
    if (!open) return undefined
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  function close() {
    setOpen(false)
    setActionError('')
    clearWatchPartyError()
  }

  async function start() {
    if (busy) return
    if (!user) {
      window.dispatchEvent(new Event('plu:open-account'))
      setOpen(false)
      return
    }
    if (!item) {
      setActionError('Open a title first, then start a watch party.')
      return
    }
    setBusy(true)
    setActionError('')
    try {
      await startWatchParty({ item, season, episode })
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not start the party.')
    } finally {
      setBusy(false)
    }
  }

  async function startTogether() {
    if (starting) return
    setStarting(true)
    setActionError('')
    try {
      await hostStartTogether()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not start the title.')
    } finally {
      setStarting(false)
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
        media: 'watch',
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
    await leaveWatchParty()
    setOpen(false)
    setActionError('')
  }

  const itemLine = item
    ? `${item.name}${item.kind !== 'movie' ? ` · S${season} E${episode}` : ''}`
    : ''

  return (
    <>
      <button
        type="button"
        className={`watch-party__trigger${active ? ' is-on' : ''}`}
        aria-label="Watch party"
        title="Watch party"
        onClick={() => {
          setActionError('')
          setOpen(true)
        }}
      >
        <Icon name="live_tv" />
      </button>

      {open &&
        createPortal(
          <div className="watch-party__backdrop" role="presentation" onClick={close}>
            <div
              className="watch-party__dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="watch-party-title"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="watch-party__head">
                <span className="watch-party__head-icon" aria-hidden="true">
                  <Icon name="live_tv" />
                </span>
                <div className="watch-party__head-copy">
                  <h3 id="watch-party-title">Watch party</h3>
                  <p>Watch the same title with members.</p>
                </div>
                <button
                  type="button"
                  className="icon-btn watch-party__close"
                  aria-label="Close watch party"
                  onClick={close}
                >
                  <Icon name="close" />
                </button>
              </div>

              {!active && (
                <>
                  <p className="watch-party__copy">
                    Everyone in the party opens the same title, season and episode. When the host
                    starts it, every player loads at the same moment with a short countdown.
                    Playback controls stay inside each player.
                  </p>
                  {!user ? (
                    <>
                      <p className="watch-party__note">Sign in to start or join a watch party.</p>
                      <div className="watch-party__actions">
                        <button
                          type="button"
                          className="btn btn--filled watch-party__wide"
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
                    <>
                      {itemLine && <p className="watch-party__pick">{itemLine}</p>}
                      <div className="watch-party__actions">
                        <button
                          type="button"
                          className="btn btn--filled watch-party__wide"
                          disabled={busy || !item}
                          onClick={() => void start()}
                        >
                          <Icon name="live_tv" />
                          {busy ? 'Starting…' : 'Start a watch party'}
                        </button>
                      </div>
                      {!item && (
                        <p className="watch-party__note">Open a title first, then start a watch party.</p>
                      )}
                    </>
                  )}
                  {actionError && (
                    <p className="watch-party__error" role="alert">
                      {actionError}
                    </p>
                  )}
                  {party.error && (
                    <p className="watch-party__error" role="alert">
                      {party.error}
                    </p>
                  )}
                </>
              )}

              {party.role && party.meta && (
                <>
                  <div className="watch-party__status">
                    <div className="watch-party__status-top">
                      <span className="watch-party__chip">
                        <Icon name={isHost ? 'star' : 'groups'} />
                        {isHost ? 'Hosting' : 'Watching'}
                      </span>
                      <span className="watch-party__title-text">
                        {party.meta.title || 'Watch party'}
                      </span>
                    </div>
                    <span className="watch-party__host">
                      {isHost
                        ? 'You pick the episode and start the title for everyone.'
                        : `Hosted by ${party.meta.hostName}${
                            party.meta.hostHandle ? ` (@${party.meta.hostHandle})` : ''
                          }`}
                    </span>
                    {party.state && (
                      <span className="watch-party__host">
                        {party.state.item.kind === 'movie'
                          ? party.state.item.name
                          : `${party.state.item.name} · S${party.state.season} E${party.state.episode}`}
                        {counting
                          ? ` · starting in ${startSeconds}s`
                          : party.state.startAt !== null
                            ? ' · started'
                            : ''}
                      </span>
                    )}
                  </div>

                  {isHost && (
                    <div className="watch-party__control">
                      <div className="watch-party__control-copy">
                        <p className="watch-party__label">Start together</p>
                        <p className="watch-party__note">
                          {counting
                            ? `Every player loads in ${startSeconds}s.`
                            : 'Every player loads at the same moment after a 4 second countdown.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn--filled watch-party__start"
                        disabled={starting || !party.state}
                        onClick={() => void startTogether()}
                      >
                        <Icon name="play_arrow" />
                        {starting ? 'Starting…' : counting ? 'Restart' : 'Start together'}
                      </button>
                    </div>
                  )}

                  {party.members.length > 0 && (
                    <div className="watch-party__members">
                      <p className="watch-party__label">
                        Watchers ({party.members.length})
                      </p>
                      <div className="watch-party__member-list">
                        {party.members.map((member) => {
                          const host = member.uid === party.meta?.hostUid
                          return (
                            <span key={member.uid} className="watch-party__member">
                              <ProfileAvatar
                                photoUrl=""
                                name={member.name}
                                handle={member.handle}
                                size={16}
                              />
                              <span className="watch-party__member-name">{member.name}</span>
                              {host && <span className="watch-party__badge">Host</span>}
                            </span>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {isHost && (
                    <div className="watch-party__invite">
                      <p className="watch-party__label">Invite a member</p>
                      {friendsState === 'loading' && (
                        <p className="watch-party__note">Loading members…</p>
                      )}
                      {friendsState === 'error' && (
                        <p className="watch-party__error">Could not load your members.</p>
                      )}
                      {friendsState === 'ready' && friends.length === 0 && (
                        <p className="watch-party__note">
                          No members yet. Add someone on the Members page first.
                        </p>
                      )}
                      {friends.length > 0 && (
                        <div className="watch-party__friend-list">
                          {friends.map((friend) => {
                            const sent = Boolean(invited[friend.uid])
                            const sending = sendingUid === friend.uid
                            return (
                              <button
                                key={friend.uid}
                                type="button"
                                className={`watch-party__friend${sent ? ' is-sent' : ''}`}
                                disabled={sent || sending}
                                onClick={() => void inviteFriend(friend)}
                              >
                                <ProfileAvatar
                                  photoUrl={friend.photoUrl}
                                  name={friend.name}
                                  handle={friend.handle}
                                  size={22}
                                />
                                <span className="watch-party__friend-copy">
                                  <span className="watch-party__friend-name">
                                    {friend.name || friend.handle || 'Member'}
                                  </span>
                                  <span className="watch-party__friend-handle">@{friend.handle}</span>
                                </span>
                                <span className="watch-party__friend-state">
                                  <Icon name={sent ? 'check' : 'send'} />
                                  {sent ? 'Invited' : sending ? 'Sending…' : 'Invite'}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {party.role === 'guest' && party.status === 'connecting' && (
                    <p className="watch-party__note">Joining the party…</p>
                  )}

                  {actionError && (
                    <p className="watch-party__error" role="alert">
                      {actionError}
                    </p>
                  )}
                  {party.error && (
                    <p className="watch-party__error" role="alert">
                      {party.error}
                    </p>
                  )}

                  <div className="watch-party__actions watch-party__actions--end">
                    <button type="button" className="btn btn--outlined" onClick={() => void leave()}>
                      {isHost ? 'End party' : 'Leave party'}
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
