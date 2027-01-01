import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { usePchat, type ChatMessage } from '@/features/hooks/use-pchat'
import { usePresenceMap } from '@/features/hooks/use-presence'
import ProfileAvatar from '@/features/components/profile-avatar/profile-avatar'
import PresenceLine from '@/features/components/presence-line/presence-line'
import ProfilePanel, { type ProfileSeed } from '@/features/components/profile-panel/profile-panel'
import PluIcon from '@/features/components/plu-icon/plu-icon'
import type { Account, Conversation } from '@/features/lib/pchat/api'
import type { PresenceActivity } from '@/features/lib/presence/types'
import { acceptChatInvite, isChatInviteExpired, type ChatInvite } from '@/features/lib/social/chat-invite'
import { startVoiceCall } from '@/features/lib/vc/call-manager'
import { useVoiceCall } from '@/features/hooks/use-voice-call'
import {
  decryptFile,
  downloadEncryptedFile,
  formatFileSize,
  isImageFile,
  MAX_FILE_BYTES,
} from '@/features/lib/pchat/files'
import './chat-page.css'

function timeLabel(at: number) {
  if (!at) return ''
  const date = new Date(at)
  const sameDay = date.toDateString() === new Date().toDateString()
  return sameDay
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

function openRoute(href: string) {
  window.dispatchEvent(new CustomEvent('plu:navigate', { detail: href }))
}

export default function ChatPage({ conversationId = '' }: { conversationId?: string }) {
  const chat = usePchat()
  const voiceCall = useVoiceCall()

  const [passphrase, setPassphrase] = useState('')
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [safety, setSafety] = useState('')
  const [profile, setProfile] = useState<ProfileSeed | null>(null)
  const [busy, setBusy] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [noticeOpen, setNoticeOpen] = useState(false)
  const [noticeBusy, setNoticeBusy] = useState(false)
  const [noticeError, setNoticeError] = useState('')
  const scroller = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLInputElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const openedFor = useRef('')

  const uid = chat.account?.uid ?? ''
  const peerOf = (members: string[]) => members.find((member) => member !== uid) ?? ''

  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
  }, [chat.messages.length, chat.activeId])

  useEffect(() => {
    setDraft('')
    setError('')
    setSafety('')
    setEditingId(null)
    setProfile(null)
    setNoticeOpen(false)
    setNoticeError('')
  }, [chat.activeId])

  // A Friends card links straight to its DM with ?conv=<id>.
  useEffect(() => {
    if (!conversationId || chat.status !== 'ready') return
    if (openedFor.current === conversationId) return
    if (!chat.conversations.some((conversation) => conversation.id === conversationId)) return
    openedFor.current = conversationId
    if (chat.activeId !== conversationId) void chat.openConversation(conversationId).catch(() => {})
  }, [conversationId, chat.status, chat.conversations, chat.activeId, chat.openConversation])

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

  const presenceUids = useMemo(
    () =>
      chat.status === 'ready'
        ? chat.conversations
            .map((conversation) => conversation.members.find((member) => member !== uid) ?? '')
            .filter(Boolean)
        : [],
    [chat.status, chat.conversations, uid],
  )
  const presence = usePresenceMap(presenceUids)

  const activeOpen = chat.active?.state === 'open'
  const activeBlocked = chat.blocks.has(chat.activePeerUid)
  const activePeer = chat.accounts[chat.activePeerUid]
  const activePresence = chat.activePeerUid ? (presence[chat.activePeerUid]?.activity ?? null) : null
  const callInProgress =
    voiceCall.phase !== 'idle' && voiceCall.phase !== 'ended' && voiceCall.phase !== 'error'

  function openFilePicker() {
    if (!activeOpen || busy) return
    if (!chat.filesNoticeAccepted) {
      setNoticeError('')
      setNoticeOpen(true)
      return
    }
    fileInput.current?.click()
  }

  async function acceptNotice() {
    if (noticeBusy) return
    setNoticeBusy(true)
    setNoticeError('')
    try {
      await chat.acceptFilesNotice()
      setNoticeOpen(false)
      fileInput.current?.click()
    } catch (err) {
      setNoticeError(err instanceof Error ? err.message : 'Could not save that choice.')
    } finally {
      setNoticeBusy(false)
    }
  }

  function onFilePicked(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.size) {
      setError('The file is empty.')
      return
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('Files can be up to 10 MB.')
      return
    }
    const caption = editingId ? '' : draft
    setDraft('')
    setEditingId(null)
    void run(() => chat.sendFile(file, caption))
  }

  /* ------------------------------------------------------------- screens */

  if (chat.status === 'signed-out') {
    return (
      <div className="chat-page chat-page--gate">
        <Gate>
          <h2>chat</h2>
          <p>Sign in to your Plutonium account to use encrypted chat.</p>
        </Gate>
      </div>
    )
  }

  if (chat.status === 'loading') {
    return (
      <div className="chat-page chat-page--gate">
        <Gate>
          <ChatLoader label="Opening chat…" />
        </Gate>
      </div>
    )
  }

  if (chat.status === 'needs-handle') {
    return (
      <div className="chat-page chat-page--gate">
        <Gate>
          <h2>claim your handle</h2>
          <p>Claim your @handle from the prompt to start chatting and add members.</p>
        </Gate>
      </div>
    )
  }

  if (chat.status === 'locked') {
    const hasVault = Boolean(chat.vault)
    return (
      <div className="chat-page chat-page--gate">
        <Gate>
          <h2>{hasVault ? 'unlock chat' : 'chat is not ready'}</h2>
          <p>
            {hasVault
              ? 'Enter your passphrase to unlock your encryption keys. This is only needed for old vaults that were set up without a saved passphrase.'
              : 'Chat keys could not be prepared for this account yet. Open Members or reload to try again.'}
          </p>
          {hasVault && (
            <form
              className="chat-page__gate-form"
              onSubmit={(event) => {
                event.preventDefault()
                void run(async () => {
                  await chat.unlock(passphrase)
                })
              }}
            >
              <label>
                <span>passphrase</span>
                <input
                  type="password"
                  value={passphrase}
                  onChange={(event) => setPassphrase(event.target.value)}
                  autoComplete="current-password"
                />
              </label>
              {error && <p className="chat-page__error">{error}</p>}
              <button type="submit" disabled={busy}>
                {busy ? 'Working…' : 'unlock'}
              </button>
            </form>
          )}
        </Gate>
      </div>
    )
  }

  /* ---------------------------------------------------------------- ready */

  return (
    <div className="chat-page">
      <aside className="chat-page__rail">
        <div className="chat-page__rail-title">
          <span className="chat-page__rail-title-text">
            <PluIcon name="chat" size={15} />
            chats
          </span>
          <span className="chat-page__rail-count">{visibleConversations.length}</span>
        </div>

        <div className="chat-page__me">
          <button
            type="button"
            className="chat-page__me-profile"
            title="Open your profile"
            onClick={() => {
              if (!chat.account) return
              setProfile({
                uid: chat.account.uid,
                handle: chat.account.handle,
                name: chat.account.name,
                photoUrl: chat.account.photoUrl,
                bio: chat.account.bio,
              })
            }}
          >
            <ProfileAvatar
              photoUrl={chat.account?.photoUrl}
              name={chat.account?.name ?? ''}
              handle={chat.account?.handle ?? ''}
              className="chat-page__pfp is-self"
            />
            <span className="chat-page__me-text">
              <span className="chat-page__name">{chat.account?.name}</span>
              <span className="chat-page__handle">@{chat.account?.handle}</span>
            </span>
          </button>
          <div className="chat-page__me-actions">
            <button
              type="button"
              className="chat-page__icon-btn"
              title="Members"
              aria-label="Open members"
              onClick={() => openRoute('pluto://members')}
            >
              <PluIcon name="friends" size={16} />
            </button>
            <button
              type="button"
              className="chat-page__icon-btn"
              title="Lock chat"
              aria-label="Lock chat"
              onClick={chat.lock}
            >
              <PluIcon name="lock" size={16} />
            </button>
          </div>
        </div>

        <div className="chat-page__list">
          {chat.conversationsLoading ? (
            <ChatLoader label="Loading chats…" />
          ) : visibleConversations.length === 0 ? (
            <p className="chat-page__hint">
              No chats yet. Open a member from the Members page to start a DM.
            </p>
          ) : (
            visibleConversations.map((conversation) => (
              <ConversationRow
                key={conversation.id}
                conversation={conversation}
                peer={chat.accounts[peerOf(conversation.members)]}
                activity={presence[peerOf(conversation.members)]?.activity ?? null}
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
          )}
        </div>
      </aside>

      <section className="chat-page__thread">
        {!chat.active ? (
          <div className="chat-page__empty">
            <span className="chat-page__empty-icon">
              <PluIcon name="chat" size={26} />
            </span>
            <p>Pick a chat, or open a member from the Members page.</p>
            <p className="chat-page__hint">Messages are end-to-end encrypted.</p>
          </div>
        ) : (
          <>
            <header className="chat-page__thread-head">
              <button
                type="button"
                className="chat-page__thread-who chat-page__thread-who--button"
                title="Open profile"
                onClick={() =>
                  setProfile({
                    uid: chat.activePeerUid,
                    handle: activePeer?.handle ?? '',
                    name: activePeer?.name ?? '',
                    photoUrl: activePeer?.photoUrl,
                    bio: activePeer?.bio,
                  })
                }
              >
                <ProfileAvatar
                  photoUrl={activePeer?.photoUrl}
                  name={activePeer?.name ?? ''}
                  handle={activePeer?.handle ?? ''}
                  className="chat-page__pfp"
                />
                <span className="chat-page__thread-who-text">
                  <span className="chat-page__thread-name">{activePeer?.name || 'Unknown'}</span>
                  <span className="chat-page__sub">
                    @{activePeer?.handle ?? 'unknown'} ·{' '}
                    {activeOpen ? 'End-to-end encrypted' : 'Closed — history is read-only'}
                  </span>
                  <PresenceLine activity={activePresence} className="chat-page__thread-presence" />
                </span>
              </button>
              <div className="chat-page__thread-actions">
                <button
                  type="button"
                  className="chat-page__action"
                  title="start voice call"
                  aria-label="Start voice call"
                  disabled={!activeOpen || busy || !activePeer || callInProgress}
                  onClick={() =>
                    void startVoiceCall({
                      peer: {
                        uid: chat.activePeerUid,
                        name: activePeer?.name || activePeer?.handle || 'Member',
                        handle: activePeer?.handle ?? '',
                        photoUrl: activePeer?.photoUrl ?? '',
                      },
                    })
                  }
                >
                  <PluIcon name="phone" size={16} />
                </button>
                <button
                  type="button"
                  className="chat-page__action"
                  title="safety number"
                  aria-label="Show safety number"
                  onClick={() =>
                    void run(async () => {
                      setSafety(await chat.safetyFor(chat.activePeerUid))
                    })
                  }
                >
                  <PluIcon name="shield" size={16} />
                </button>
                {activeBlocked ? (
                  <button
                    type="button"
                    className="chat-page__action"
                    title="unblock"
                    aria-label="Unblock account"
                    onClick={() => void run(() => chat.unblock(chat.activePeerUid))}
                  >
                    <PluIcon name="unlock" size={16} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="chat-page__action is-danger"
                    title="block"
                    aria-label="Block account"
                    onClick={() => {
                      if (confirm('Block this account? Neither of you can message the other.')) void run(chat.blockActive)
                    }}
                  >
                    <PluIcon name="block" size={16} />
                  </button>
                )}
                <button
                  type="button"
                  className="chat-page__action"
                  title="remove chat"
                  aria-label="Remove chat"
                  onClick={() => {
                    if (confirm('Remove this chatspace from your list?')) void run(chat.removeActive)
                  }}
                >
                  <PluIcon name="trash" size={16} />
                </button>
                <button
                  type="button"
                  className="chat-page__action"
                  title="back to chats"
                  aria-label="Back to chats"
                  onClick={chat.closeConversation}
                >
                  <PluIcon name="back" size={16} />
                </button>
              </div>
            </header>

            {safety && (
              <div className="chat-page__safety">
                <span className="chat-page__safety-label">
                  <PluIcon name="shield" size={14} />
                  safety number
                </span>
                <code>{safety}</code>
              </div>
            )}

            {chat.keyChange && (
              <div className="chat-page__banner">
                <span className="chat-page__banner-text">
                  <PluIcon name="alert" size={15} />
                  Their encryption keys changed since you verified them.
                </span>
                <button type="button" onClick={() => void run(chat.acceptKeyChange)}>
                  <PluIcon name="check" size={13} />
                  accept new keys
                </button>
              </div>
            )}

            {error && (
              <div className="chat-page__banner is-error">
                <span className="chat-page__banner-text">
                  <PluIcon name="alert" size={15} />
                  {error}
                </span>
              </div>
            )}

            <div className="chat-page__messages" ref={scroller} aria-busy={chat.threadLoading}>
              {chat.threadLoading && chat.messages.length === 0 ? (
                <ChatLoader label="Opening chat…" />
              ) : (
                <>
                  {chat.messages.length === 0 && <p className="chat-page__hint">No messages yet.</p>}
                  {chat.messages.map((message) => {
                    const hasFile = Boolean(message.file || message.localFile)
                    const hasBody = Boolean(message.text || hasFile || message.invite)
                    return (
                      <div
                        key={message.id}
                        className={`chat-page__msg${message.from === uid ? ' is-mine' : ''}${
                          hasBody ? '' : ' is-broken'
                        }${
                          message.status === 'uploading' || message.status === 'sending' ? ' is-pending' : ''
                        }${message.status === 'failed' ? ' is-failed' : ''}`}
                      >
                        {hasFile && <FileBubble message={message} convId={chat.activeId ?? ''} />}
                        {message.invite ? (
                          <InviteBubble
                            invite={message.invite}
                            mine={message.from === uid}
                            hostPhotoUrl={message.from === uid ? chat.account?.photoUrl : activePeer?.photoUrl}
                          />
                        ) : message.text ? (
                          <div className="chat-page__bubble">{message.text}</div>
                        ) : !hasFile ? (
                          <div className="chat-page__bubble">
                            Cannot read this message (keys do not match).
                          </div>
                        ) : null}
                        <div className="chat-page__meta">
                          {timeLabel(message.at)}
                          {message.editedAt ? ' · edited' : ''}
                          {message.from !== uid && hasBody && !message.verified ? ' · unverified' : ''}
                          {message.status === 'uploading' && (
                            <span className="chat-page__msg-state">Uploading…</span>
                          )}
                          {message.status === 'sending' && (
                            <span className="chat-page__msg-state">Sending…</span>
                          )}
                          {message.status === 'failed' && (
                            <>
                              <span className="chat-page__msg-state is-failed">Not sent</span>
                              <button
                                type="button"
                                className="chat-page__msg-retry"
                                title="Retry"
                                aria-label="Retry message"
                                onClick={() => void run(() => chat.retryMessage(message.id))}
                              >
                                <PluIcon name="retry" size={13} />
                              </button>
                            </>
                          )}
                          {message.from === uid && activeOpen && message.text && !message.status && !message.invite && (
                            <button
                              type="button"
                              className="chat-page__msg-edit"
                              title="Edit"
                              aria-label="Edit message"
                              onClick={() => {
                                setEditingId(message.id)
                                setDraft(message.text)
                                composer.current?.focus()
                              }}
                            >
                              <PluIcon name="edit" size={13} />
                            </button>
                          )}
                          {message.from === uid && activeOpen && hasFile && (!message.status || message.status === 'failed') && (
                            <button
                              type="button"
                              className="chat-page__msg-delete"
                              title="Remove file"
                              aria-label="Remove file attachment"
                              onClick={() => {
                                if (confirm('Remove this file from the message for both of you?'))
                                  void run(() => chat.removeFile(message.id))
                              }}
                            >
                              <PluIcon name="close" size={13} />
                            </button>
                          )}
                          {message.from === uid && (!message.status || message.status === 'failed') && (
                            <button
                              type="button"
                              className="chat-page__msg-delete"
                              title="Delete"
                              aria-label="Delete message"
                              onClick={() => {
                                if (message.status === 'failed' || confirm('Delete this message for both of you?'))
                                  void run(() => chat.removeMessage(message.id))
                              }}
                            >
                              <PluIcon name="trash" size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </>
              )}
            </div>

            {editingId && (
              <div className="chat-page__editing">
                <span className="chat-page__editing-label">
                  <PluIcon name="edit" size={13} />
                  Editing message
                </span>
                <button
                  type="button"
                  className="chat-page__editing-cancel"
                  title="Cancel editing"
                  aria-label="Cancel editing"
                  onClick={() => {
                    setEditingId(null)
                    setDraft('')
                  }}
                >
                  <PluIcon name="close" size={13} />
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
                    if (target) {
                      setDraft(text)
                      setEditingId(target)
                    }
                    throw err
                  }
                })
              }}
            >
              <button
                type="button"
                className="chat-page__attach"
                onClick={openFilePicker}
                disabled={!activeOpen || busy}
                aria-label="Attach a file"
                title="Attach a file (10 MB max)"
              >
                <PluIcon name="attach" size={18} />
              </button>
              <input
                ref={fileInput}
                type="file"
                className="chat-page__file-input"
                onChange={onFilePicked}
                tabIndex={-1}
                aria-hidden="true"
              />
              <input
                ref={composer}
                className="chat-page__input"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={editingId ? 'Edit your message' : activeOpen ? 'Message' : 'This chatspace is closed'}
                maxLength={4000}
                disabled={!activeOpen}
              />
              <button
                type="submit"
                className="chat-page__send"
                disabled={!activeOpen || busy}
                title={editingId ? 'Save changes' : 'Send message'}
                aria-label={editingId ? 'Save changes' : 'Send message'}
              >
                <PluIcon name={editingId ? 'check' : 'send'} size={17} />
              </button>
            </form>
          </>
        )}
      </section>

      {profile && (
        <ProfilePanel
          profile={profile}
          onClose={() => setProfile(null)}
          actions={
            profile.uid === chat.account?.uid ? (
              <button
                type="button"
                className="profile-panel__primary"
                onClick={() => {
                  setProfile(null)
                  openRoute('pluto://settings')
                }}
              >
                <PluIcon name="edit" size={14} />
                Edit profile
              </button>
            ) : (
              <button
                type="button"
                className="profile-panel__primary"
                onClick={() => {
                  setProfile(null)
                  composer.current?.focus()
                }}
              >
                <PluIcon name="chat" size={14} />
                Message
              </button>
            )
          }
        />
      )}

      {noticeOpen && (
        <div
          className="chat-page__notice-backdrop"
          role="presentation"
          onClick={() => {
            if (!noticeBusy) setNoticeOpen(false)
          }}
        >
          <div
            className="chat-page__notice"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pchat-files-notice-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="pchat-files-notice-title">Files are stored on Discord</h3>
            <p>
              When you send a file in pChat, your browser encrypts it before upload. Stelena stores the
              encrypted file in a private Discord server and channel.
            </p>
            <ul>
              <li>
                Stelena and Discord can see the encrypted file and its size, but not the file contents or
                the original file name. Stelena also sees which account uploaded it.
              </li>
              <li>
                The file name, type, size, and decryption key are inside the encrypted pChat message.
              </li>
              <li>Only you and the person in this chat can decrypt the file.</li>
              <li>Files stay in the private Discord channel even if you delete the message in pChat.</li>
              <li>Each file can be up to 10 MB. You can send one file per message.</li>
            </ul>
            {noticeError && <p className="chat-page__notice-error">{noticeError}</p>}
            <div className="chat-page__notice-actions">
              <button
                type="button"
                className="chat-page__ghost"
                onClick={() => setNoticeOpen(false)}
                disabled={noticeBusy}
              >
                cancel
              </button>
              <button
                type="button"
                className="chat-page__notice-accept"
                onClick={() => void acceptNotice()}
                disabled={noticeBusy}
              >
                {noticeBusy ? 'Saving…' : 'I understand'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ pieces */

function Gate({ children }: { children: ReactNode }) {
  return <div className="chat-page__gate">{children}</div>
}

function ChatLoader({ label }: { label: string }) {
  return (
    <div className="chat-page__loader" role="status" aria-label={label}>
      <img className="chat-page__loader-mark" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
    </div>
  )
}

function triggerDownload(url: string, name: string) {
  const link = document.createElement('a')
  link.href = url
  link.download = name || 'file'
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
}

function inviteCopy(invite: ChatInvite, mine: boolean, host: string) {
  switch (invite.kind) {
    case 'rounds':
      return {
        title: mine ? 'ROUNDS invite sent' : `${host} invited you`,
        sub: mine
          ? 'They can accept this invite in chat to join your ROUNDS room.'
          : 'Accept to join their ROUNDS room.',
        meta: mine ? 'ROUNDS' : `Hosted by @${invite.hostHandle || 'member'}`,
      }
    case 'vm':
      return {
        title: mine ? 'VM invite sent' : `${host} invited you`,
        sub: mine
          ? 'They can accept this invite in chat to control your VM.'
          : 'Accept to control a shared virtual machine with them.',
        meta: mine ? 'Shared VM' : `Hosted by @${invite.hostHandle || 'member'}`,
      }
    case 'ptransfer':
      return {
        title: mine ? 'File transfer sent' : `${host} sent you a file`,
        sub: mine
          ? 'They can accept this invite in chat to receive your file.'
          : `Accept to receive ${invite.fileName || 'this file'} on pTransfer.`,
        meta: mine
          ? `pTransfer${invite.fileName ? ` · ${invite.fileName}` : ''}`
          : `From @${invite.hostHandle || 'member'}`,
      }
    case 'listen':
      if (invite.media === 'watch') {
        return {
          title: mine ? 'Watch party invite sent' : `${host} started a watch party`,
          sub: mine
            ? 'They can accept this invite in chat to watch with you.'
            : `Accept to watch ${invite.title || 'together'} together.`,
          meta: mine ? 'Watch party' : `Hosted by @${invite.hostHandle || 'member'}`,
        }
      }
      return {
        title: mine ? 'Listen party invite sent' : `${host} started a listen party`,
        sub: mine
          ? 'They can accept this invite in chat to listen with you.'
          : `Accept to listen to ${invite.title || (invite.media === 'radio' ? 'radio' : 'music')} together.`,
        meta: mine ? 'Listen party' : `Hosted by @${invite.hostHandle || 'member'}`,
      }
    case 'playables':
      return {
        title: mine ? 'Playables invite sent' : `${host} invited you`,
        sub: mine
          ? 'They can accept this invite in chat to play in your room.'
          : `Accept to play ${invite.gameName} in their room.`,
        meta: mine ? `Playables · ${invite.gameName}` : `Hosted by @${invite.hostHandle || 'member'}`,
      }
    case 'call':
      return {
        title: mine ? 'Voice call invite sent' : `${host} is calling you`,
        sub: mine
          ? 'They can accept this invite in chat to start the call.'
          : 'Accept to join the voice call.',
        meta: mine ? 'Voice call' : `Call from @${invite.hostHandle || 'member'}`,
      }
  }
}

function InviteBubble({
  invite,
  mine,
  hostPhotoUrl,
}: {
  invite: ChatInvite
  mine: boolean
  hostPhotoUrl?: string
}) {
  const expired = isChatInviteExpired(invite)
  const host = invite.hostName || invite.hostHandle || 'A member'
  const copy = inviteCopy(invite, mine, host)
  return (
    <div className={`chat-page__vm-invite${mine ? ' is-mine' : ''}`}>
      <div className="chat-page__vm-invite-head">
        {!mine && (
          <ProfileAvatar
            photoUrl={hostPhotoUrl || invite.hostPhotoUrl}
            name={invite.hostName}
            handle={invite.hostHandle}
            size={38}
          />
        )}
        <div className="chat-page__vm-invite-text">
          <span className="chat-page__vm-invite-title">{copy.title}</span>
          <span className="chat-page__vm-invite-sub">{copy.sub}</span>
        </div>
      </div>
      <div className="chat-page__vm-invite-foot">
        <span className="chat-page__vm-invite-meta">
          {copy.meta}
          {expired ? ' · Expired' : ''}
        </span>
        {!mine && (
          <button
            type="button"
            className="chat-page__vm-invite-accept"
            disabled={expired}
            onClick={() => acceptChatInvite(invite)}
          >
            {expired ? 'Expired' : <><PluIcon name="check" size={13} /> Accept</>}
          </button>
        )}
      </div>
    </div>
  )
}

function isVideoFile(file: { name: string; type: string }): boolean {
  if (file.type.startsWith('video/')) return true
  return /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name)
}

function FileBubble({ message, convId }: { message: ChatMessage; convId: string }) {
  const file = message.file
  const localFile = message.localFile
  const image = file
    ? isImageFile(file)
    : localFile
      ? isImageFile({ name: localFile.name, type: localFile.type })
      : false
  const video = file
    ? !image && isVideoFile(file)
    : localFile
      ? !image && isVideoFile({ name: localFile.name, type: localFile.type })
      : false
  const name = file?.name ?? localFile?.name ?? 'File'
  const size = file?.size ?? localFile?.size ?? 0
  const type = file?.type ?? localFile?.type ?? ''
  const [previewUrl, setPreviewUrl] = useState('')
  const [previewOpen, setPreviewOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    let objectUrl = ''
    setPreviewUrl('')
    setError('')
    setLoading(false)
    if (!image && !video) return
    if (localFile) {
      objectUrl = URL.createObjectURL(localFile)
      setPreviewUrl(objectUrl)
      return () => URL.revokeObjectURL(objectUrl)
    }
    if (!file) return
    setLoading(true)
    void (async () => {
      try {
        const ciphertext = await downloadEncryptedFile(file.id)
        const plain = await decryptFile(file, ciphertext, convId)
        if (cancelled) return
        const blob = new Blob([plain as unknown as BlobPart], {
          type: file.type || 'application/octet-stream',
        })
        objectUrl = URL.createObjectURL(blob)
        setPreviewUrl(objectUrl)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load this image.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
    // The file object is rebuilt on every poll; its id and key are the stable parts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convId, file?.id, file?.key, file?.iv, file?.type, image, video, localFile])

  useEffect(() => {
    if (!previewOpen) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setPreviewOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [previewOpen])

  async function download() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (localFile) {
        const url = URL.createObjectURL(localFile)
        triggerDownload(url, name)
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
        return
      }
      if (!file) return
      let url = previewUrl
      let temporary = false
      if (!url) {
        const ciphertext = await downloadEncryptedFile(file.id)
        const plain = await decryptFile(file, ciphertext, convId)
        const blob = new Blob([plain as unknown as BlobPart], {
          type: file.type || 'application/octet-stream',
        })
        url = URL.createObjectURL(blob)
        temporary = true
      }
      triggerDownload(url, name)
      if (temporary) window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load that file.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`chat-page__file${image ? ' is-image' : ''}${video ? ' is-video' : ''}`}>
      {image ? (
        <div className={`chat-page__file-preview${previewUrl ? '' : ' is-loading'}`}>
          {previewUrl ? (
            <button
              type="button"
              className="chat-page__file-open"
              onClick={() => setPreviewOpen(true)}
              aria-label={`Open larger preview of ${name}`}
            >
              <img src={previewUrl} alt={name} draggable={false} />
            </button>
          ) : loading ? (
            <span className="chat-page__file-loading" role="status" aria-label="Loading preview">
              <img className="chat-page__file-spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
            </span>
          ) : (
            <span className="chat-page__file-loading">{error || 'Preview unavailable'}</span>
          )}
          <div className="chat-page__file-overlay">
            <div className="chat-page__file-info">
              <span className="chat-page__file-name">{name}</span>
              <span className="chat-page__file-meta">
                {type ? `${type} · ` : ''}
                {formatFileSize(size)}
              </span>
            </div>
            <button
              type="button"
              className="chat-page__file-download"
              onClick={() => void download()}
              disabled={busy || (!file && !localFile)}
              aria-label={busy ? 'Loading file' : `Download ${name}`}
              title={`Download ${name}`}
            >
              {busy ? (
                <img className="chat-page__file-spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
              ) : (
                <PluIcon name="download" size={15} />
              )}
            </button>
          </div>
        </div>
      ) : (
        <>
          {video && (
            <div className={`chat-page__file-preview chat-page__file-preview--video${previewUrl ? '' : ' is-loading'}`}>
              {previewUrl ? (
                <video className="chat-page__file-video" src={previewUrl} controls playsInline preload="metadata" />
              ) : loading ? (
                <span className="chat-page__file-loading" role="status" aria-label="Loading video">
                  <img className="chat-page__file-spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                </span>
              ) : (
                <span className="chat-page__file-loading">{error || 'Video unavailable'}</span>
              )}
            </div>
          )}
          <div className="chat-page__file-row">
            <div className="chat-page__file-info">
              <span className="chat-page__file-name">{name}</span>
              <span className="chat-page__file-meta">
                {formatFileSize(size)}
                {type ? ` · ${type}` : ''}
              </span>
            </div>
            <button
              type="button"
              className="chat-page__file-download"
              onClick={() => void download()}
              disabled={busy || (!file && !localFile)}
              aria-label={busy ? 'Loading file' : `Download ${name}`}
              title={`Download ${name}`}
            >
              {busy ? (
                <img className="chat-page__file-spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
              ) : (
                <PluIcon name="download" size={15} />
              )}
            </button>
          </div>
          {error && <span className="chat-page__file-error">{error}</span>}
        </>
      )}
      {previewOpen &&
        previewUrl &&
        createPortal(
          <div
            className="chat-preview-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={`Image preview: ${name}`}
            onClick={() => setPreviewOpen(false)}
          >
            <button
              type="button"
              className="chat-preview-close"
              aria-label="Close image preview"
              onClick={(event) => {
                event.stopPropagation()
                setPreviewOpen(false)
              }}
            >
              ×
            </button>
            <img
              className="chat-preview-image"
              src={previewUrl}
              alt={name}
              draggable={false}
              onClick={(event) => event.stopPropagation()}
            />
          </div>,
          document.body,
        )}
    </div>
  )
}

function ConversationRow({
  conversation,
  peer,
  activity,
  unread,
  active,
  onOpen,
}: {
  conversation: Conversation
  peer?: Account
  activity: PresenceActivity | null
  unread: boolean
  active: boolean
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      className={`chat-page__row${active ? ' is-active' : ''}`}
      title={peer?.name || peer?.handle || 'Unknown'}
      aria-label={`Chat with ${peer?.name || peer?.handle || 'Unknown'}`}
      onClick={onOpen}
    >
      <ProfileAvatar
        photoUrl={peer?.photoUrl}
        name={peer?.name ?? ''}
        handle={peer?.handle ?? ''}
        className="chat-page__pfp"
      />
      <span className="chat-page__row-body">
        <span className="chat-page__row-top">
          <span className="chat-page__row-name">{peer?.name || peer?.handle || 'Unknown'}</span>
          <span className="chat-page__time">{timeLabel(conversation.lastAt)}</span>
        </span>
        <span className="chat-page__sub">
          @{peer?.handle ?? 'unknown'}
          {conversation.state === 'closed' ? ' · closed' : ''}
        </span>
        <PresenceLine activity={activity} />
      </span>
      {unread && <span className="chat-page__dot" />}
    </button>
  )
}
