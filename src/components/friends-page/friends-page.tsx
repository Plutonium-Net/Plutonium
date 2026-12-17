import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { useSocial } from '@/hooks/use-social'
import { usePresenceMap } from '@/hooks/use-presence'
import ProfileAvatar from '@/components/profile-avatar/profile-avatar'
import PresenceLine from '@/components/presence-line/presence-line'
import type { Account } from '@/lib/pchat/api'
import type { FriendRequest, SentRequest } from '@/lib/social/api'
import './friends-page.css'

type Tab = 'friends' | 'requests' | 'people'

function openRoute(href: string) {
  window.dispatchEvent(new CustomEvent('plu:navigate', { detail: href }))
}

function sinceLabel(at: number) {
  if (!at) return ''
  return new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
}

export default function FriendsPage() {
  const social = useSocial()

  const [tab, setTab] = useState<Tab>('friends')
  const [selectedUid, setSelectedUid] = useState<string | null>(null)
  const [addQuery, setAddQuery] = useState('')
  const [found, setFound] = useState<Account | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmUnfriend, setConfirmUnfriend] = useState(false)

  const selected = useMemo(
    () => social.friends.find((friend) => friend.uid === selectedUid) ?? null,
    [social.friends, selectedUid],
  )
  const presence = usePresenceMap(social.status === 'ready' ? social.friends.map((friend) => friend.uid) : [])
  const selectedActivity = selectedUid ? (presence[selectedUid]?.activity ?? null) : null

  useEffect(() => {
    if (selectedUid && !selected) setSelectedUid(null)
  }, [selectedUid, selected])

  useEffect(() => {
    if (tab === 'people') void social.refreshDirectory()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])

  useEffect(() => {
    setConfirmUnfriend(false)
  }, [selectedUid])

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

  const isFriend = Boolean(found && social.friends.some((friend) => friend.uid === found.uid))
  const incomingFromFound = found ? social.requests.find((request) => request.from === found.uid) : undefined
  const sentToFound = found ? social.sent.find((request) => request.id === found.uid) : undefined

  /* ------------------------------------------------------------- screens */

  if (social.status === 'signed-out') {
    // Members only. Tabs redirect out of Friends when signed out; render no
    // page content in the brief gap before the tab resets.
    return null
  }

  if (social.status === 'loading') {
    return (
      <div className="friends-page friends-page--gate">
        <Gate>
          <div className="friends-page__loader" role="status" aria-label="Opening friends">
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
          <p>Your @handle is how people find you. Claim it first, then come back to add friends.</p>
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

  /* ---------------------------------------------------------------- ready */

  const dmsOn = !social.settings.dmsOff

  return (
    <div className="friends-page">
      <aside className="friends-page__rail">
        <div className="friends-page__me">
          <ProfileAvatar photoUrl={social.account.photoUrl} name={social.account.name} handle={social.account.handle} />
          <div className="friends-page__me-text">
            <span className="friends-page__name">{social.account.name}</span>
            <span className="friends-page__handle">@{social.account.handle}</span>
          </div>
        </div>

        <form
          className="friends-page__add"
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault()
            void run(async () => {
              const account = await social.lookup(addQuery)
              setFound(account)
            })
          }}
        >
          <div className="friends-page__field">
            <input
              value={addQuery}
              onChange={(event) => {
                setAddQuery(event.target.value)
                setFound(null)
              }}
              placeholder="@handle"
              aria-label="Find by handle"
              autoCapitalize="off"
              spellCheck={false}
            />
          </div>
          <button type="submit" disabled={busy || !addQuery.trim()}>
            find
          </button>
        </form>

        {found && (
          <div className="friends-page__found">
            <div className="friends-page__found-who">
              <ProfileAvatar photoUrl={found.photoUrl} name={found.name} handle={found.handle} />
              <div className="friends-page__found-text">
                <strong>@{found.handle}</strong>
                <span>{found.name}</span>
              </div>
            </div>
            {isFriend ? (
              <button type="button" disabled={busy} onClick={() => messageFriend(found.uid)}>
                open chat
              </button>
            ) : incomingFromFound ? (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await social.acceptRequest(incomingFromFound)
                    setSelectedUid(found.uid)
                    setTab('friends')
                  })
                }
              >
                accept request
              </button>
            ) : sentToFound ? (
              <span className="friends-page__note">Request sent. Waiting for an answer.</span>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => social.sendRequest(found))}
              >
                send friend request
              </button>
            )}
          </div>
        )}

        <div className="friends-page__tabs" role="tablist">
          {(['friends', 'people', 'requests'] as Tab[]).map((entry) => (
            <button
              key={entry}
              type="button"
              role="tab"
              aria-selected={tab === entry}
              className={tab === entry ? 'is-active' : ''}
              onClick={() => setTab(entry)}
            >
              {entry === 'friends'
                ? `friends (${social.friends.length})`
                : entry === 'people'
                  ? `people (${social.directory.length})`
                  : 'requests'}
              {entry === 'requests' && social.requests.length > 0 && (
                <span className="friends-page__pill">{social.requests.length}</span>
              )}
            </button>
          ))}
        </div>

        <div className="friends-page__list">
          {tab === 'friends' &&
            (social.friends.length === 0 ? (
              <p className="friends-page__hint">
                No friends yet. Check the People tab, find someone by exact @handle, or accept a request.
              </p>
            ) : (
              social.friends.map((friend) => (
                <button
                  key={friend.uid}
                  type="button"
                  className={`friends-page__row${friend.uid === selectedUid ? ' is-active' : ''}`}
                  onClick={() => setSelectedUid(friend.uid)}
                >
                  <ProfileAvatar photoUrl={friend.photoUrl} name={friend.name} handle={friend.handle} />
                  <span className="friends-page__row-body">
                    <span className="friends-page__row-name">{friend.name || friend.handle}</span>
                    <span className="friends-page__sub">@{friend.handle}</span>
                    <PresenceLine activity={presence[friend.uid]?.activity ?? null} />
                  </span>
                </button>
              ))
            ))}

          {tab === 'people' &&
            (social.directory.length === 0 ? (
              <p className="friends-page__hint">
                No people in the public list yet. You can still find someone by their exact @handle above.
              </p>
            ) : (
              social.directory.map((person) => {
                const friend = social.friends.find((entry) => entry.uid === person.uid)
                const incoming = social.requests.find((request) => request.from === person.uid)
                const sent = social.sent.find((request) => request.id === person.uid)
                return (
                  <div key={person.uid} className="friends-page__row friends-page__row--person">
                    <ProfileAvatar photoUrl={person.photoUrl} name={person.name} handle={person.handle} />
                    <span className="friends-page__row-body">
                      <span className="friends-page__row-name">{person.name || person.handle}</span>
                      <span className="friends-page__sub">@{person.handle}</span>
                    </span>
                    {friend ? (
                      <button
                        type="button"
                        className="friends-page__row-action"
                        disabled={busy}
                        onClick={() => messageFriend(person.uid)}
                      >
                        message
                      </button>
                    ) : incoming ? (
                      <button
                        type="button"
                        className="friends-page__row-action"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await social.acceptRequest(incoming)
                            setSelectedUid(person.uid)
                            setTab('friends')
                          })
                        }
                      >
                        accept
                      </button>
                    ) : sent ? (
                      <span className="friends-page__note">sent</span>
                    ) : (
                      <button
                        type="button"
                        className="friends-page__row-action"
                        disabled={busy}
                        onClick={() => void run(() => social.sendRequest(person))}
                      >
                        add
                      </button>
                    )}
                  </div>
                )
              })
            ))}

          {tab === 'requests' && (
            <>
              <p className="friends-page__section">waiting on you</p>
              {social.requests.length === 0 && <p className="friends-page__hint">No incoming requests.</p>}
              {social.requests.map((request) => (
                <RequestRow
                  key={request.id}
                  request={request}
                  busy={busy}
                  onAccept={() =>
                    void run(async () => {
                      await social.acceptRequest(request)
                      setSelectedUid(request.from)
                      setTab('friends')
                    })
                  }
                  onDecline={() => void run(() => social.declineRequest(request))}
                />
              ))}

              <p className="friends-page__section">sent</p>
              {social.sent.length === 0 && <p className="friends-page__hint">No sent requests.</p>}
              {social.sent.map((request) => (
                <SentRow
                  key={request.id}
                  request={request}
                  busy={busy}
                  onCancel={() => void run(() => social.cancelRequest(request))}
                />
              ))}
            </>
          )}
        </div>
      </aside>

      <section className="friends-page__main">
        {error && <div className="friends-page__banner is-error">{error}</div>}

        {selected ? (
          <div className="friends-page__profile">
            <ProfileAvatar photoUrl={selected.photoUrl} name={selected.name} handle={selected.handle} size={64} />
            <div className="friends-page__profile-text">
              <h2>{selected.name || selected.handle}</h2>
              <p className="friends-page__profile-handle">@{selected.handle}</p>
              <PresenceLine activity={selectedActivity} className="friends-page__profile-presence" />
              {selected.since > 0 && (
                <p className="friends-page__sub">Friends since {sinceLabel(selected.since)}</p>
              )}
            </div>
            <div className="friends-page__profile-actions">
              <button
                type="button"
                className="friends-page__primary"
                disabled={busy}
                onClick={() => messageFriend(selected.uid)}
              >
                Message
              </button>
              {confirmUnfriend ? (
                <>
                  <button
                    type="button"
                    className="friends-page__ghost"
                    disabled={busy}
                    onClick={() => setConfirmUnfriend(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="friends-page__ghost is-danger"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await social.unfriend(selected.uid)
                        setConfirmUnfriend(false)
                      })
                    }
                  >
                    Remove friend
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="friends-page__ghost is-danger"
                  disabled={busy}
                  onClick={() => setConfirmUnfriend(true)}
                >
                  Unfriend
                </button>
              )}
            </div>
            <p className="friends-page__hint friends-page__profile-hint">
              Chat messages are end-to-end encrypted. DMs are tied to the friendship, and the history stays readable
              after you unfriend.
            </p>
          </div>
        ) : (
          <div className="friends-page__empty">
            <p>Pick a friend to see their card, or add someone from the People tab.</p>
            <p className="friends-page__hint">You can also open a chat with any friend from their card.</p>
          </div>
        )}

        <div className="friends-page__settings">
          <h3>Privacy</h3>

          <div className="friends-page__setting">
            <div>
              <span className="friends-page__setting-title">Public user list</span>
              <span className="friends-page__sub">
                Show your handle, name and photo in the list of people. Turn off to hide yourself from the list. On
                by default.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={social.listed}
              aria-label="Public user list"
              className={`friends-page__switch${social.listed ? ' is-on' : ''}`}
              disabled={busy}
              onClick={() => void run(() => social.setListed(!social.listed))}
            >
              <span />
            </button>
          </div>

          <div className="friends-page__setting">
            <div>
              <span className="friends-page__setting-title">Direct messages</span>
              <span className="friends-page__sub">
                When off, nobody can send messages in a DM that includes you.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={dmsOn}
              aria-label="Direct messages"
              className={`friends-page__switch${dmsOn ? ' is-on' : ''}`}
              disabled={busy}
              onClick={() => void run(() => social.updateSettings({ dmsOff: dmsOn }))}
            >
              <span />
            </button>
          </div>

          <div className="friends-page__setting">
            <div>
              <span className="friends-page__setting-title">Share my activity</span>
              <span className="friends-page__sub">
                Let friends see what you are doing and join you. Off by default.
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={social.account.shareActivity === true}
              aria-label="Share my activity"
              className={`friends-page__switch${social.account.shareActivity === true ? ' is-on' : ''}`}
              disabled={busy}
              onClick={() => void run(() => social.setShareActivity(social.account?.shareActivity !== true))}
            >
              <span />
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}

/* ------------------------------------------------------------------ pieces */

function Gate({ children }: { children: ReactNode }) {
  return <div className="friends-page__gate">{children}</div>
}

function RequestRow({
  request,
  busy,
  onAccept,
  onDecline,
}: {
  request: FriendRequest
  busy: boolean
  onAccept: () => void
  onDecline: () => void
}) {
  return (
    <div className="friends-page__request">
      <div className="friends-page__request-top">
        <ProfileAvatar photoUrl={request.photoUrl} name={request.name} handle={request.handle} />
        <div className="friends-page__row-body">
          <span className="friends-page__row-name">{request.name || request.handle}</span>
          <span className="friends-page__sub">@{request.handle}</span>
        </div>
      </div>
      <div className="friends-page__request-actions">
        <button type="button" disabled={busy} onClick={onAccept}>
          accept
        </button>
        <button type="button" disabled={busy} onClick={onDecline}>
          decline
        </button>
      </div>
    </div>
  )
}

function SentRow({ request, busy, onCancel }: { request: SentRequest; busy: boolean; onCancel: () => void }) {
  return (
    <div className="friends-page__request">
      <div className="friends-page__request-top">
        <div className="friends-page__row-body">
          <span className="friends-page__row-name">@{request.handle || 'pending'}</span>
          <span className="friends-page__sub">Waiting for an answer.</span>
        </div>
      </div>
      <div className="friends-page__request-actions">
        <button type="button" disabled={busy} onClick={onCancel}>
          cancel
        </button>
      </div>
    </div>
  )
}

