import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useSocial } from '@/features/hooks/use-social'
import { usePresenceMap } from '@/features/hooks/use-presence'
import ProfileAvatar from '@/features/components/profile-avatar/profile-avatar'
import PresenceLine from '@/features/components/presence-line/presence-line'
import ProfilePanel, { type ProfileSeed } from '@/features/components/profile-panel/profile-panel'
import PluIcon from '@/features/components/plu-icon/plu-icon'
import type { Account } from '@/features/lib/pchat/api'
import type { FriendRequest } from '@/features/lib/social/api'
import './friends-page.css'

function openRoute(href: string) {
  window.dispatchEvent(new CustomEvent('plu:navigate', { detail: href }))
}

export default function FriendsPage() {
  const social = useSocial()

  const [viewed, setViewed] = useState<ProfileSeed | null>(null)
  const [addQuery, setAddQuery] = useState('')
  const [found, setFound] = useState<Account | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const presence = usePresenceMap(social.status === 'ready' ? social.friends.map((friend) => friend.uid) : [])

  useEffect(() => {
    setViewed(null)
  }, [social.account?.uid])

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  function messageFriend(peerUid: string) {
    void run(async () => {
      const convId = await social.openDirectMessage(peerUid)
      if (convId) openRoute(`pluto://chat?conv=${encodeURIComponent(convId)}`)
    })
  }

  function openProfile(profile: ProfileSeed) {
    setViewed(profile)
  }

  const isFriend = Boolean(found && social.friends.some((friend) => friend.uid === found.uid))
  const incomingFromFound = found ? social.requests.find((request) => request.from === found.uid) : undefined
  const sentToFound = found ? social.sent.find((request) => request.id === found.uid) : undefined
  const viewedFriend = viewed ? (social.friends.find((friend) => friend.uid === viewed.uid) ?? null) : null
  const viewedIncoming = viewed ? (social.requests.find((request) => request.from === viewed.uid) ?? null) : null
  const viewedIsSelf = Boolean(viewed && social.account && viewed.uid === social.account.uid)

  function profileActions(): ReactNode {
    if (!viewed) return null
    if (viewedIsSelf) {
      return (
        <button
          type="button"
          className="profile-panel__primary"
          onClick={() => {
            setViewed(null)
            openRoute('pluto://settings')
          }}
        >
          <PluIcon name="edit" size={14} />
          Edit profile
        </button>
      )
    }
    if (viewedFriend) {
      return (
        <>
          <button
            type="button"
            className="profile-panel__primary"
            disabled={busy}
            onClick={() => {
              setViewed(null)
              messageFriend(viewedFriend.uid)
            }}
          >
            <PluIcon name="chat" size={14} />
            Message
          </button>
          <button
            type="button"
            className="friends-page__remove"
            disabled={busy}
            onClick={() => {
              if (!confirm(`Remove @${viewedFriend.handle} from your members?`)) return
              void run(async () => {
                await social.unfriend(viewedFriend.uid)
                setViewed(null)
              })
            }}
          >
            <PluIcon name="user-x" size={14} />
            Remove member
          </button>
        </>
      )
    }
    if (viewedIncoming) {
      return (
        <button
          type="button"
          className="profile-panel__primary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await social.acceptRequest(viewedIncoming)
              setViewed(null)
            })
          }
        >
          <PluIcon name="check" size={14} />
          Accept request
        </button>
      )
    }
    if (viewed && social.sent.some((request) => request.id === viewed.uid)) return null
    return (
      <button
        type="button"
        className="profile-panel__primary"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            await social.sendRequest({
              uid: viewed.uid,
              handle: viewed.handle,
              name: viewed.name,
              photoUrl: viewed.photoUrl ?? '',
            })
          })
        }
      >
        <PluIcon name="user-plus" size={14} />
        Add member
      </button>
    )
  }

  /* ------------------------------------------------------------- screens */

  if (social.status === 'signed-out') {
    return (
      <div className="friends-page friends-page--gate">
        <Gate>
          <h2>members</h2>
          <p>Sign in to your Plutonium account to find members and send requests.</p>
        </Gate>
      </div>
    )
  }

  if (social.status === 'loading') {
    return (
      <div className="friends-page friends-page--gate">
        <Gate>
          <div className="friends-page__loader" role="status" aria-label="Opening members">
            <img className="friends-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
          </div>
        </Gate>
      </div>
    )
  }

  if (social.status === 'needs-handle') {
    return (
      <div className="friends-page friends-page--gate">
        <Gate>
          <h2>claim your handle</h2>
          <p>Your @handle is how people find you. Claim it first, then come back to add members.</p>
        </Gate>
      </div>
    )
  }

  if (!social.account) {
    return (
      <div className="friends-page friends-page--gate">
        <Gate>
          <p>Could not load your account.</p>
        </Gate>
      </div>
    )
  }

  const me = social.account
  const friendIds = new Set(social.friends.map((friend) => friend.uid))
  const requestIds = new Set(social.requests.map((request) => request.from))
  const otherMembers = social.directory.filter(
    (person) => person.uid !== me.uid && !friendIds.has(person.uid) && !requestIds.has(person.uid),
  )

  return (
    <div className="friends-page">
      <header className="friends-page__head">
        <h2 className="friends-page__title">Members</h2>
        <p className="friends-page__sub">Find friends, view requests and meet people on Plutonium.</p>
      </header>
      <div className="friends-page__top">
        <form
          className="friends-page__search"
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault()
            void run(async () => {
              const account = await social.lookup(addQuery)
              setFound(account)
            })
          }}
        >
          <PluIcon name="search" size={16} />
          <input
            value={addQuery}
            onChange={(event) => {
              setAddQuery(event.target.value)
              setFound(null)
            }}
            placeholder="find by @handle"
            aria-label="Find by handle"
            autoCapitalize="off"
            spellCheck={false}
          />
          <button type="submit" disabled={busy || !addQuery.trim()} title="Find account" aria-label="Find account">
            <PluIcon name="search" size={15} />
          </button>
        </form>
      </div>

      <div className="friends-page__scroll">
        {error && <p className="friends-page__error">{error}</p>}

        {found && (
          <div className="friends-page__card friends-page__card--found">
            <button
              type="button"
              className="friends-page__card-open"
              title="Open profile"
              onClick={() =>
                openProfile({
                  uid: found.uid,
                  handle: found.handle,
                  name: found.name,
                  photoUrl: found.photoUrl,
                  bio: found.bio,
                })
              }
            >
              <ProfileAvatar photoUrl={found.photoUrl} name={found.name} handle={found.handle} size={42} />
              <span className="friends-page__card-copy">
                <span className="friends-page__card-name">{found.name || found.handle}</span>
                <span className="friends-page__card-sub">@{found.handle}</span>
              </span>
            </button>
            {isFriend ? (
              <button type="button" className="friends-page__pill-btn" disabled={busy} onClick={() => messageFriend(found.uid)}>
                <PluIcon name="chat" size={14} />
                message
              </button>
            ) : incomingFromFound ? (
              <button
                type="button"
                className="friends-page__pill-btn"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await social.acceptRequest(incomingFromFound)
                    setFound(null)
                  })
                }
              >
                <PluIcon name="check" size={14} />
                accept request
              </button>
            ) : sentToFound ? (
              <span className="friends-page__note">
                <PluIcon name="clock" size={13} />
                Request sent
              </span>
            ) : (
              <button
                type="button"
                className="friends-page__pill-btn"
                disabled={busy}
                onClick={() => void run(() => social.sendRequest(found))}
              >
                <PluIcon name="user-plus" size={14} />
                add member
              </button>
            )}
          </div>
        )}

        <p className="friends-page__label">
          friends
          <span className="friends-page__count">{social.friends.length}</span>
        </p>

        {social.friends.length === 0 ? (
          <p className="friends-page__hint">No friends yet. Add someone from the member list below.</p>
        ) : (
          <div className="friends-page__grid">
            {social.friends.map((friend) => (
              <div key={friend.uid} className="friends-page__card">
                <button
                  type="button"
                  className="friends-page__card-open"
                  title="Open profile"
                  onClick={() =>
                    openProfile({
                      uid: friend.uid,
                      handle: friend.handle,
                      name: friend.name,
                      photoUrl: friend.photoUrl,
                      bio: friend.bio,
                    })
                  }
                >
                  <ProfileAvatar photoUrl={friend.photoUrl} name={friend.name} handle={friend.handle} size={42} />
                  <span className="friends-page__card-copy">
                    <span className="friends-page__card-name">{friend.name || friend.handle}</span>
                    <span className="friends-page__card-sub">@{friend.handle}</span>
                    <PresenceLine activity={presence[friend.uid]?.activity ?? null} />
                  </span>
                </button>
                <button
                  type="button"
                  className="friends-page__card-action"
                  title="Message"
                  aria-label={`Message @${friend.handle}`}
                  disabled={busy}
                  onClick={() => messageFriend(friend.uid)}
                >
                  <PluIcon name="chat" size={15} />
                </button>
              </div>
            ))}
          </div>
        )}

        {social.requests.length > 0 && (
          <>
            <p className="friends-page__label">
              requests
              <span className="friends-page__count">{social.requests.length}</span>
            </p>
            <div className="friends-page__grid">
              {social.requests.map((request) => (
                <RequestCard
                  key={request.id}
                  request={request}
                  busy={busy}
                  onOpen={() =>
                    openProfile({
                      uid: request.from,
                      handle: request.handle,
                      name: request.name,
                      photoUrl: request.photoUrl,
                    })
                  }
                  onAccept={() =>
                    void run(async () => {
                      await social.acceptRequest(request)
                    })
                  }
                  onDecline={() => void run(() => social.declineRequest(request))}
                />
              ))}
            </div>
          </>
        )}

        <p className="friends-page__label">
          members
          <span className="friends-page__count">{otherMembers.length}</span>
        </p>

        {otherMembers.length === 0 ? (
          <p className="friends-page__hint">No other members in the public list yet.</p>
        ) : (
          <div className="friends-page__grid">
            {otherMembers.map((person) => {
              const sent = social.sent.some((request) => request.id === person.uid)
              return (
                <div key={person.uid} className="friends-page__card">
                  <button
                    type="button"
                    className="friends-page__card-open"
                    title="Open profile"
                    onClick={() =>
                      openProfile({
                        uid: person.uid,
                        handle: person.handle,
                        name: person.name,
                        photoUrl: person.photoUrl,
                        bio: person.bio,
                      })
                    }
                  >
                    <ProfileAvatar photoUrl={person.photoUrl} name={person.name} handle={person.handle} size={42} />
                    <span className="friends-page__card-copy">
                      <span className="friends-page__card-name">{person.name || person.handle}</span>
                      <span className="friends-page__card-sub">@{person.handle}</span>
                    </span>
                  </button>
                  {sent ? (
                    <span className="friends-page__card-note" title="Request sent">
                      <PluIcon name="clock" size={14} />
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="friends-page__card-action"
                      title="Add member"
                      aria-label={`Add @${person.handle}`}
                      disabled={busy}
                      onClick={() => void run(() => social.sendRequest(person))}
                    >
                      <PluIcon name="user-plus" size={15} />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {viewed && (
        <ProfilePanel
          profile={viewed}
          onClose={() => setViewed(null)}
          actions={profileActions()}
          note={error || undefined}
        />
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ pieces */

function Gate({ children }: { children: ReactNode }) {
  return <div className="friends-page__gate">{children}</div>
}

function RequestCard({
  request,
  busy,
  onOpen,
  onAccept,
  onDecline,
}: {
  request: FriendRequest
  busy: boolean
  onOpen: () => void
  onAccept: () => void
  onDecline: () => void
}) {
  return (
    <div className="friends-page__card friends-page__card--request">
      <button type="button" className="friends-page__card-open" title="Open profile" onClick={onOpen}>
        <ProfileAvatar photoUrl={request.photoUrl} name={request.name} handle={request.handle} size={42} />
        <span className="friends-page__card-copy">
          <span className="friends-page__card-name">{request.name || request.handle}</span>
          <span className="friends-page__card-sub">@{request.handle}</span>
        </span>
      </button>
      <div className="friends-page__request-actions">
        <button type="button" className="friends-page__pill-btn" disabled={busy} onClick={onAccept}>
          <PluIcon name="check" size={14} />
          accept
        </button>
        <button
          type="button"
          className="friends-page__card-action"
          title="Decline"
          aria-label={`Decline request from @${request.handle}`}
          disabled={busy}
          onClick={onDecline}
        >
          <PluIcon name="close" size={14} />
        </button>
      </div>
    </div>
  )
}
