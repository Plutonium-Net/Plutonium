import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import McPage from '@/components/mc-page/mc-page'
import ProfileAvatar from '@/components/profile-avatar/profile-avatar'
import TiltedCard, { TiltedCardLayer } from '@/components/tilted-card/tilted-card'
import { currentSession } from '@/lib/cloud-store'
import { usePresenceActivity } from '@/hooks/use-presence-activity'
import { sendRoundsInvite } from '@/lib/pchat/invites'
import { listFriends, type Friend } from '@/lib/social/api'
import { takePendingRoundsInvite, type RoundsInvite } from '@/lib/social/rounds-invite'
import './specialty-page.css'

type SpecialtyGame = {
  id: string
  name: string
  cover: string
  /* The client runs through McPage, which also syncs the account name and skin. */
  client?: boolean
  /* The game build. Empty until its link is added. */
  url?: string
}

const GAMES: SpecialtyGame[] = [
  {
    id: 'mc',
    name: 'Plutonium Client',
    cover: '/specialty/mc.png',
    client: true,
  },
  {
    id: 'rounds',
    name: 'ROUNDS',
    cover: '/specialty/rounds.jpg',
    url: 'https://rounds.plutoniumnet.work',
  },
  {
    id: 'subnautica',
    name: 'Subnautica',
    cover: '/specialty/subnautica.jpg',
    url: 'https://subnautica.plutoniumnet.work',
  },
  {
    id: 'gd',
    name: 'Geometry Dash',
    cover: '/specialty/gd.webp',
    url: 'https://gd.plutoniumnet.work',
  },
  {
    id: 'msc2',
    name: 'Madalin Stunt Cars 2',
    cover: '/specialty/msc2.webp',
    url: 'https://msc2.plutoniumnet.work',
  },
  {
    id: 'sm3',
    name: 'Scrap Metal 3',
    cover: '/specialty/sm3.webp',
    url: 'https://sm3.plutoniumnet.work',
  },
]

// A link can still name a game that has left the list. That link shows the
// list, so the shell keeps its top bar. Only a game that is really here takes
// the whole viewport.
export function isSpecialtyGame(id: string) {
  return GAMES.some((game) => game.id === id)
}

// Posted by a game's own quit button, the way the client posts it.
const BACK_MESSAGE = 'pluto:back-to-plutonium'
const ROUNDS_INVITE_TTL_MS = 10 * 60 * 1000

type InvitedFriend = Pick<Friend, 'uid' | 'handle' | 'name' | 'photoUrl'>

function openRoute(href: string) {
  window.dispatchEvent(new CustomEvent('plu:navigate', { detail: href }))
}

/* pluto://specialty: games that do not belong in the main catalog.
   A game opens on pluto://specialty#<id> and owns the whole screen, as the
   client does. Escape only closes the invite dialog, never the game. */
export default function SpecialtyPage({ launchId = '' }: { launchId?: string }) {
  const active = GAMES.find((game) => game.id === launchId) ?? null
  usePresenceActivity(active ? { kind: 'specialty-game', id: active.id, title: active.name } : null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const frameReadyRef = useRef(false)

  const [inviteOpen, setInviteOpen] = useState(false)
  const [roomCode, setRoomCode] = useState('')
  const [friends, setFriends] = useState<Friend[]>([])
  const [friendsLoading, setFriendsLoading] = useState(false)
  const [inviteError, setInviteError] = useState('')
  const [invitingUid, setInvitingUid] = useState('')
  const [invitedFriends, setInvitedFriends] = useState<Record<string, InvitedFriend>>({})

  const postToFrame = useCallback((message: Record<string, unknown>) => {
    const win = frameRef.current?.contentWindow
    if (!win) return
    try {
      win.postMessage({ plu: true, ...message }, '*')
    } catch {
      // The frame is gone or not reachable yet.
    }
  }, [])

  const openRoundsInvite = useCallback((code: string) => {
    const next = code.trim()
    if (!next) return
    setRoomCode(next)
    setInvitedFriends({})
    setInviteOpen(true)
    setInviteError('')

    const account = currentSession()
    if (!account) {
      setFriends([])
      setFriendsLoading(false)
      setInviteError('Sign in to invite a friend.')
      return
    }

    setFriendsLoading(true)
    void listFriends(account.uid)
      .then((list) => setFriends(list))
      .catch((error: unknown) => {
        setFriends([])
        setInviteError(error instanceof Error ? error.message : 'Could not load your friends.')
      })
      .finally(() => setFriendsLoading(false))
  }, [])

  useEffect(() => {
    frameReadyRef.current = false
    setInviteOpen(false)
    setRoomCode('')
    setFriends([])
    setFriendsLoading(false)
    setInviteError('')
    setInvitingUid('')
    setInvitedFriends({})
  }, [launchId])

  useEffect(() => {
    if (!launchId || !inviteOpen) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      if (!invitingUid) setInviteOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [launchId, inviteOpen, invitingUid])

  // A game can leave with its own back or quit button. The client page has its
  // own listener; this one is for the games held in the plain frame. The
  // ROUNDS frame also uses this channel for its room code and ready handshake.
  useEffect(() => {
    if (!active || active.client) return
    function onMessage(event: MessageEvent) {
      const frame = frameRef.current
      if (!frame || !frame.contentWindow || event.source !== frame.contentWindow) return
      const data = event.data as { plu?: unknown; type?: unknown; code?: unknown } | null
      if (!data) return

      if (data.type === BACK_MESSAGE) {
        openRoute('pluto://specialty')
        return
      }

      if (active?.id !== 'rounds' || data.plu !== true) return

      if (data.type === 'pluto:rounds-room') {
        if (typeof data.code === 'string' && data.code.trim()) openRoundsInvite(data.code)
        return
      }

      if (data.type === 'pluto:rounds-ready') {
        frameReadyRef.current = true
        const pending = takePendingRoundsInvite()
        if (pending) postToFrame({ type: 'pluto:rounds-join', code: pending.roomCode })
      }
    }

    window.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('message', onMessage)
      frameReadyRef.current = false
    }
  }, [active, openRoundsInvite, postToFrame])

  // Accepting an invite while ROUNDS is already open should not reload the
  // frame. The saved invite waits for the frame's ready message if needed.
  useEffect(() => {
    if (active?.id !== 'rounds') return
    function onJoin(event: Event) {
      const detail = (event as CustomEvent<RoundsInvite>).detail
      if (!detail || detail.kind !== 'rounds') return
      event.preventDefault()
      if (!frameReadyRef.current) return
      const pending = takePendingRoundsInvite()
      const code = pending?.roomCode || detail.roomCode
      if (code) postToFrame({ type: 'pluto:rounds-join', code })
    }
    window.addEventListener('plu:rounds-join', onJoin)
    return () => window.removeEventListener('plu:rounds-join', onJoin)
  }, [active, postToFrame])

  async function inviteFriend(friend: Friend) {
    const account = currentSession()
    if (!account || !roomCode || invitingUid) return
    setInvitingUid(friend.uid)
    setInviteError('')
    try {
      await sendRoundsInvite({
        uid: account.uid,
        peerUid: friend.uid,
        roomCode,
        expiresAt: Date.now() + ROUNDS_INVITE_TTL_MS,
      })
      setInvitedFriends((current) => ({
        ...current,
        [friend.uid]: {
          uid: friend.uid,
          handle: friend.handle,
          name: friend.name,
          photoUrl: friend.photoUrl,
        },
      }))
      setInviteOpen(false)
    } catch (error) {
      setInviteError(error instanceof Error ? error.message : 'Could not send that invite.')
    } finally {
      setInvitingUid('')
    }
  }

  if (active) {
    return (
      <div className="specialty-page specialty-page--playing">
        {active.client ? (
          <McPage onBack={() => openRoute('pluto://specialty')} />
        ) : active.url ? (
          <>
            {active.id === 'rounds' &&
              inviteOpen &&
              createPortal(
                <div
                  className="specialty-invite-backdrop"
                  role="presentation"
                  onClick={() => {
                    if (!invitingUid) setInviteOpen(false)
                  }}
                >
                  <div
                    className="specialty-invite-dialog"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="specialty-invite-title"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <div className="specialty-invite-head">
                      <div>
                        <h3 id="specialty-invite-title">Invite a friend</h3>
                        <p>Choose a friend to join your ROUNDS room.</p>
                      </div>
                      <button
                        type="button"
                        className="specialty-invite-close"
                        aria-label="Close invite list"
                        disabled={Boolean(invitingUid)}
                        onClick={() => setInviteOpen(false)}
                      >
                        ×
                      </button>
                    </div>
                    {inviteError && <p className="specialty-invite-error">{inviteError}</p>}
                    <div className="specialty-invite-list">
                      {friendsLoading ? (
                        <div
                          className="specialty-invite-loading"
                          role="status"
                          aria-label="Loading friends"
                        >
                          <img
                            className="specialty-invite-spinner"
                            src="/spinner.svg"
                            alt=""
                            aria-hidden="true"
                            draggable={false}
                          />
                        </div>
                      ) : friends.length === 0 ? (
                        <p className="specialty-invite-note">
                          No friends yet. Add someone from the Friends page first.
                        </p>
                      ) : (
                        friends.map((friend) => {
                          const isInvited = Boolean(invitedFriends[friend.uid])
                          const sending = invitingUid === friend.uid
                          return (
                            <button
                              key={friend.uid}
                              type="button"
                              className={`specialty-invite-friend${isInvited ? ' is-invited' : ''}`}
                              disabled={Boolean(invitingUid) || isInvited}
                              onClick={() => void inviteFriend(friend)}
                            >
                              <ProfileAvatar
                                photoUrl={friend.photoUrl}
                                name={friend.name}
                                handle={friend.handle}
                                size={34}
                              />
                              <span className="specialty-invite-friend-text">
                                <span className="specialty-invite-friend-name">
                                  {friend.name || friend.handle}
                                </span>
                                <span className="specialty-invite-friend-handle">
                                  @{friend.handle}
                                </span>
                              </span>
                              <span className="specialty-invite-friend-action">
                                {isInvited ? 'Invited' : sending ? 'Sending…' : 'Invite'}
                              </span>
                            </button>
                          )
                        })
                      )}
                    </div>
                    <p className="specialty-invite-note">
                      The invite is sent in your chat. They can accept it there or from the notification.
                    </p>
                  </div>
                </div>,
                document.body,
              )}
            <iframe
              ref={frameRef}
              className="specialty-page__frame"
              src={active.url}
              title={active.name}
              allow="autoplay; fullscreen; gamepad; clipboard-read; clipboard-write"
            />
          </>
        ) : (
          <p className="specialty-page__note">This game has no link yet.</p>
        )}
      </div>
    )
  }

  return (
    <div className="specialty-page">
      <div className="specialty-page__scroll">
        <div className="specialty-page__inner">
          <header className="specialty-page__head">
            <h1 className="specialty-page__title">specialty games</h1>
            <p className="specialty-page__meta">{GAMES.length} games</p>
          </header>

          <div className="specialty-page__grid">
            {GAMES.map((game, index) => {
              const ready = Boolean(game.client || game.url)
              return (
                <div className="specialty-page__card" key={game.id}>
                  <TiltedCard
                    imageSrc={game.cover}
                    altText={game.name}
                    containerWidth="100%"
                    containerHeight="100%"
                    imageWidth="100%"
                    imageHeight="100%"
                    radius={12}
                    rotateAmplitude={7}
                    scaleOnHover={1.03}
                    smoothness={0}
                    glare={0.28}
                    shadow={0.25}
                    parallax={0.5}
                    introDelay={index * 60}
                    onClick={ready ? () => openRoute(`pluto://specialty#${game.id}`) : undefined}
                  >
                    <TiltedCardLayer depth={26}>
                      <span className="specialty-page__card-label">
                        <span className="specialty-page__card-name">{game.name}</span>
                        {!ready && <span className="specialty-page__card-meta">Link coming soon</span>}
                      </span>
                    </TiltedCardLayer>
                  </TiltedCard>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
