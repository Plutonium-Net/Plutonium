import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import GlassSurface from '@/components/glass-surface/GlassSurface'
import PillGlass from '@/components/glass-pill/pill-glass'
import { usePchat } from '@/hooks/use-pchat'
import type { Account, Conversation, FriendRequest, SentRequest } from '@/lib/pchat/api'
import './chat-page.css'

type Tab = 'chats' | 'requests' | 'add'

function timeLabel(at: number) {
  if (!at) return ''
  const date = new Date(at)
  const sameDay = date.toDateString() === new Date().toDateString()
  return sameDay
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

export default function ChatPage() {
  const chat = usePchat()

  const [tab, setTab] = useState<Tab>('chats')
  const [handle, setHandle] = useState('')
  const [name, setName] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [confirmPass, setConfirmPass] = useState('')
  const [addQuery, setAddQuery] = useState('')
  const [found, setFound] = useState<Account | null>(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [safety, setSafety] = useState('')
  const [busy, setBusy] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLInputElement>(null)

  const uid = chat.account?.uid ?? ''
  const peerOf = (members: string[]) => members.find((member) => member !== uid) ?? ''

  useEffect(() => {
    setName((current) => current || chat.account?.name || '')
  }, [chat.account?.name])

  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
  }, [chat.messages.length, chat.activeId])

  useEffect(() => {
    setDraft('')
    setError('')
    setSafety('')
    setEditingId(null)
  }, [chat.activeId])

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

  const visibleConversations = useMemo(
    () =>
      chat.conversations
        .filter((conversation) => !chat.hidden.has(conversation.id))
        .filter((conversation) => !chat.blocks.has(peerOf(conversation.members)))
        .sort((a, b) => b.lastAt - a.lastAt),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chat.conversations, chat.hidden, chat.blocks, uid],
  )

  // A peer can have several chatspaces (a closed one plus a newer request), so
  // always prefer the open one when the UI asks "do we already have a chat?".
  const conversationWith = (peerUid: string) =>
    chat.conversations.find(
      (conversation) => peerOf(conversation.members) === peerUid && conversation.state === 'open',
    ) ??
    chat.conversations.find((conversation) => peerOf(conversation.members) === peerUid) ??
    null

  const activeOpen = chat.active?.state === 'open'
  const activeBlocked = chat.blocks.has(chat.activePeerUid)
  const activePeer = chat.accounts[chat.activePeerUid]

  /* ------------------------------------------------------------- screens */

  if (chat.status === 'signed-out') {
    return (
      <div className="chat-page">
        <Gate>
          <h2>Chat</h2>
          <p>Sign in to your Plutonium account to use encrypted chat.</p>
        </Gate>
      </div>
    )
  }

  if (chat.status === 'loading') {
    return (
      <div className="chat-page">
        <Gate>
          <p>Opening chat…</p>
        </Gate>
      </div>
    )
  }

  if (chat.status === 'needs-handle') {
    return (
      <div className="chat-page">
        <Gate>
          <h2>Claim your handle</h2>
          <p>A handle is how people add you. It cannot be changed later.</p>
          <form
            className="chat-page__gate-form"
            onSubmit={(event) => {
              event.preventDefault()
              void run(async () => {
                await chat.claimHandle(handle, name)
              })
            }}
          >
            <label>
              <span>Handle</span>
              <input
                value={handle}
                onChange={(event) => setHandle(event.target.value.replace(/^@+/, ''))}
                placeholder="yourname"
                maxLength={20}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <label>
              <span>Display name</span>
              <input value={name} onChange={(event) => setName(event.target.value)} maxLength={32} />
            </label>
            {error && <p className="chat-page__error">{error}</p>}
            <button type="submit" disabled={busy}>
              {busy ? 'Claiming…' : 'Claim handle'}
            </button>
          </form>
        </Gate>
      </div>
    )
  }

  if (chat.status === 'locked') {
    const creating = !chat.vault
    return (
      <div className="chat-page">
        <Gate>
          <h2>{creating ? 'Set up encryption' : 'Unlock chat'}</h2>
          <p>
            {creating
              ? 'Your messages are end-to-end encrypted. Choose a passphrase for your keys; it is saved with your account so chat reopens without asking.'
              : 'Enter your passphrase to unlock your encryption keys.'}
          </p>
          <form
            className="chat-page__gate-form"
            onSubmit={(event) => {
              event.preventDefault()
              void run(async () => {
                if (creating) await chat.createKeys(passphrase)
                else await chat.unlock(passphrase)
              })
            }}
          >
            <label>
              <span>Passphrase</span>
              <input
                type="password"
                value={passphrase}
                onChange={(event) => setPassphrase(event.target.value)}
                autoComplete={creating ? 'new-password' : 'current-password'}
              />
            </label>
            {creating && (
              <label>
                <span>Confirm passphrase</span>
                <input
                  type="password"
                  value={confirmPass}
                  onChange={(event) => setConfirmPass(event.target.value)}
                  autoComplete="new-password"
                />
              </label>
            )}
            {error && <p className="chat-page__error">{error}</p>}
            <button type="submit" disabled={busy}>
              {busy ? 'Working…' : creating ? 'Create keys' : 'Unlock'}
            </button>
          </form>
        </Gate>
      </div>
    )
  }

  /* ---------------------------------------------------------------- ready */

  return (
    <div className="chat-page">
      <aside className="chat-page__rail">
        <div className="chat-page__me">
          {chat.account?.photoUrl && (
            <img className="chat-page__pfp is-self" src={chat.account.photoUrl} alt="" />
          )}
          <div className="chat-page__me-text">
            <span className="chat-page__name">{chat.account?.name}</span>
            <span className="chat-page__handle">@{chat.account?.handle}</span>
          </div>
          <button type="button" className="chat-page__ghost" onClick={chat.lock}>
            <PillGlass radius={8} />
            Lock
          </button>
        </div>

        <div className="chat-page__tabs" role="tablist">
          {(['chats', 'requests', 'add'] as Tab[]).map((entry) => (
            <button
              key={entry}
              type="button"
              role="tab"
              aria-selected={tab === entry}
              className={tab === entry ? 'is-active' : ''}
              onClick={() => setTab(entry)}
            >
              <PillGlass radius={7} />
              {entry === 'chats' ? 'Chats' : entry === 'requests' ? 'Requests' : 'Add'}
              {entry === 'requests' && chat.requests.length > 0 && (
                <span className="chat-page__pill">{chat.requests.length}</span>
              )}
            </button>
          ))}
        </div>

        <div className="chat-page__list">
          {tab === 'chats' &&
            (visibleConversations.length === 0 ? (
              <p className="chat-page__hint">No chatspaces yet. Add someone by their @handle.</p>
            ) : (
              visibleConversations.map((conversation) => (
                <ConversationRow
                  key={conversation.id}
                  conversation={conversation}
                  peer={chat.accounts[peerOf(conversation.members)]}
                  unread={
                    conversation.state === 'open' &&
                    conversation.lastAt > (chat.reads[conversation.id] ?? 0) &&
                    conversation.lastFrom !== '' &&
                    conversation.lastFrom !== uid
                  }
                  active={conversation.id === chat.activeId}
                  onOpen={() => void chat.openConversation(conversation.id)}
                />
              ))
            ))}

          {tab === 'requests' && (
            <>
              {chat.requests.length === 0 && chat.sent.length === 0 && (
                <p className="chat-page__hint">Nothing waiting on you.</p>
              )}
              {chat.requests.map((request) => (
                <RequestRow
                  key={request.id}
                  request={request}
                  peer={chat.accounts[request.from]}
                  onAccept={() => void run(() => chat.acceptFriend(request))}
                  onDecline={() => void run(() => chat.declineFriend(request))}
                />
              ))}
              {chat.sent.map((request) => (
                <SentRow
                  key={request.id}
                  request={request}
                  onCancel={() => void run(() => chat.cancelFriend(request))}
                />
              ))}
            </>
          )}

          {tab === 'add' && (
            <div className="chat-page__add">
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  void run(async () => {
                    const account = await chat.lookupHandle(addQuery)
                    setFound(account)
                  })
                }}
              >
                <div className="chat-page__field">
                  <PillGlass radius={10} />
                  <input
                    value={addQuery}
                    onChange={(event) => {
                      setAddQuery(event.target.value)
                      setFound(null)
                    }}
                    placeholder="@handle"
                    autoCapitalize="off"
                    spellCheck={false}
                  />
                </div>
                <button type="submit" disabled={busy}>
                  <PillGlass radius={10} />
                  Find
                </button>
              </form>

              {found && (
                <div className="chat-page__found">
                  <PillGlass radius={12} />
                  <strong>@{found.handle}</strong>
                  <span>{found.name}</span>
                  {conversationWith(found.uid)?.state === 'open' ? (
                    <button
                      type="button"
                      onClick={() => void chat.openConversation(conversationWith(found.uid)!.id)}
                    >
                      Open chatspace
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run(() => chat.requestFriend(found))}
                    >
                      {conversationWith(found.uid) ? 'Request again' : 'Send friend request'}
                    </button>
                  )}
                </div>
              )}

              <p className="chat-page__hint">
                There is no public directory. Type the exact handle you were given.
              </p>
            </div>
          )}
        </div>
      </aside>

      <section className="chat-page__thread">
        {!chat.active ? (
          <div className="chat-page__empty">
            <p>Pick a chat, or add someone by their @handle.</p>
            <p className="chat-page__hint">Messages are end-to-end encrypted.</p>
          </div>
        ) : (
          <>
            <header className="chat-page__thread-head">
              <div className="chat-page__thread-who">
                {activePeer?.photoUrl && (
                  <img className="chat-page__pfp" src={activePeer.photoUrl} alt="" />
                )}
                <div className="chat-page__thread-who-text">
                  <span className="chat-page__thread-name">{activePeer?.name || 'Unknown'}</span>
                  <span className="chat-page__sub">
                    @{activePeer?.handle ?? 'unknown'} ·{' '}
                    {activeOpen ? 'End-to-end encrypted' : 'Closed — history is read-only'}
                  </span>
                </div>
              </div>
              <div className="chat-page__thread-actions">
                <button
                  type="button"
                  className="chat-page__ghost"
                  onClick={() =>
                    void run(async () => {
                      setSafety(await chat.safetyFor(chat.activePeerUid))
                    })
                  }
                >
                  <PillGlass radius={8} />
                  Safety number
                </button>
                {activeOpen && (
                  <button
                    type="button"
                    className="chat-page__ghost"
                    onClick={() => {
                      if (confirm('Close this chatspace for both of you?')) void run(chat.unfriend)
                    }}
                  >
                    <PillGlass radius={8} />
                    Unfriend
                  </button>
                )}
                {activeBlocked ? (
                  <button
                    type="button"
                    className="chat-page__ghost"
                    onClick={() => void run(() => chat.unblock(chat.activePeerUid))}
                  >
                    <PillGlass radius={8} />
                    Unblock
                  </button>
                ) : (
                  <button
                    type="button"
                    className="chat-page__ghost is-danger"
                    onClick={() => {
                      if (confirm('Block this account? Neither of you can message the other.'))
                        void run(chat.blockActive)
                    }}
                  >
                    <PillGlass radius={8} />
                    Block
                  </button>
                )}
                <button
                  type="button"
                  className="chat-page__ghost"
                  onClick={() => {
                    if (confirm('Remove this chatspace from your list?')) void run(chat.removeActive)
                  }}
                >
                  <PillGlass radius={8} />
                  Remove
                </button>
                <button type="button" className="chat-page__ghost" onClick={chat.closeConversation}>
                  <PillGlass radius={8} />
                  Back
                </button>
              </div>
            </header>

            {safety && (
              <div className="chat-page__safety">
                <span className="chat-page__sub">Safety number</span>
                <code>{safety}</code>
              </div>
            )}

            {chat.keyChange && (
              <div className="chat-page__banner">
                <span>Their encryption keys changed since you verified them.</span>
                <button type="button" onClick={() => void run(chat.acceptKeyChange)}>
                  Accept new keys
                </button>
              </div>
            )}

            {error && <div className="chat-page__banner is-error">{error}</div>}

            <div className="chat-page__messages" ref={scroller}>
              {chat.messages.length === 0 && <p className="chat-page__hint">No messages yet.</p>}
              {chat.messages.map((message) => (
                <div
                  key={message.id}
                  className={`chat-page__msg${message.from === uid ? ' is-mine' : ''}${
                    message.text ? '' : ' is-broken'
                  }`}
                >
                  <div className="chat-page__bubble">
                    {message.text || 'Cannot read this message (keys do not match).'}
                  </div>
                  <div className="chat-page__meta">
                    {timeLabel(message.at)}
                    {message.editedAt ? ' · edited' : ''}
                    {message.from !== uid && message.text && !message.verified ? ' · unverified' : ''}
                    {message.from === uid && activeOpen && message.text && (
                      <button
                        type="button"
                        className="chat-page__msg-edit"
                        onClick={() => {
                          setEditingId(message.id)
                          setDraft(message.text)
                          composer.current?.focus()
                        }}
                      >
                        Edit
                      </button>
                    )}
                    {message.from === uid && (
                      <button
                        type="button"
                        className="chat-page__msg-delete"
                        onClick={() => {
                          if (confirm('Delete this message for both of you?'))
                            void run(() => chat.removeMessage(message.id))
                        }}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {editingId && (
              <div className="chat-page__editing">
                <span>Editing message</span>
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null)
                    setDraft('')
                  }}
                >
                  Cancel
                </button>
              </div>
            )}

            <form
              className="chat-page__composer"
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault()
                const text = draft
                if (!text.trim()) return
                const target = editingId
                setDraft('')
                setEditingId(null)
                void run(async () => {
                  try {
                    if (target) await chat.editMessage(target, text)
                    else await chat.send(text)
                  } catch (err) {
                    setDraft(text)
                    setEditingId(target)
                    throw err
                  }
                })
              }}
            >
              <PillGlass radius={12} />
              <input
                ref={composer}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={
                  editingId ? 'Edit your message' : activeOpen ? 'Message' : 'This chatspace is closed'
                }
                maxLength={4000}
                disabled={!activeOpen}
              />
              <button type="submit" disabled={!activeOpen || busy}>
                {editingId ? 'Save' : 'Send'}
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  )
}

/* ------------------------------------------------------------------ pieces */

function Gate({ children }: { children: ReactNode }) {
  return (
    <div className="chat-page__gate">
      <div className="chat-page__gate-glass" aria-hidden="true">
        <GlassSurface
          className="chat-page__gate-surface"
          width="100%"
          height="100%"
          borderRadius={16}
          backgroundOpacity={0.1}
          saturation={1.2}
          displace={0.5}
        />
      </div>
      {children}
    </div>
  )
}

function ConversationRow({
  conversation,
  peer,
  unread,
  active,
  onOpen,
}: {
  conversation: Conversation
  peer?: Account
  unread: boolean
  active: boolean
  onOpen: () => void
}) {
  return (
    <button type="button" className={`chat-page__row${active ? ' is-active' : ''}`} onClick={onOpen}>
      <PillGlass radius={12} />
      {peer?.photoUrl && <img className="chat-page__pfp" src={peer.photoUrl} alt="" />}
      <span className="chat-page__row-body">
        <span className="chat-page__row-top">
          <span className="chat-page__row-name">{peer?.name || peer?.handle || 'Unknown'}</span>
          <span className="chat-page__time">{timeLabel(conversation.lastAt)}</span>
        </span>
        <span className="chat-page__sub">
          @{peer?.handle ?? 'unknown'}
          {conversation.state === 'closed' ? ' · closed' : ''}
        </span>
      </span>
      {unread && <span className="chat-page__dot" />}
    </button>
  )
}

function RequestRow({
  request,
  peer,
  onAccept,
  onDecline,
}: {
  request: FriendRequest
  peer?: Account
  onAccept: () => void
  onDecline: () => void
}) {
  return (
    <div className="chat-page__request">
      <PillGlass radius={12} />
      <div className="chat-page__row-top">
        <span className="chat-page__handle">@{peer?.handle ?? request.handle ?? 'unknown'}</span>
        <span className="chat-page__time">{timeLabel(request.createdAt ?? 0)}</span>
      </div>
      <span className="chat-page__sub">{peer?.name ?? request.name ?? ''}</span>
      <div className="chat-page__request-actions">
        <button type="button" onClick={onAccept}>
          <PillGlass radius={8} />
          Accept
        </button>
        <button type="button" onClick={onDecline}>
          <PillGlass radius={8} />
          Decline
        </button>
      </div>
    </div>
  )
}

function SentRow({ request, onCancel }: { request: SentRequest; onCancel: () => void }) {
  return (
    <div className="chat-page__request">
      <PillGlass radius={12} />
      <div className="chat-page__row-top">
        <span className="chat-page__handle">@{request.handle || 'pending'}</span>
        <span className="chat-page__time">waiting</span>
      </div>
      <span className="chat-page__sub">No answer yet.</span>
      <div className="chat-page__request-actions">
        <button type="button" onClick={onCancel}>
          <PillGlass radius={8} />
          Cancel
        </button>
      </div>
    </div>
  )
}
