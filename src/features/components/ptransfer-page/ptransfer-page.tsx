import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAccount } from '@/features/hooks/use-account'
import { DownloadController, claimSession, type DownloadState } from '@/features/lib/ptransfer/download'
import {
  MAX_LENGTH,
  MIN_LENGTH,
  deriveKey,
  formatBytes,
  formatEta,
  formatIdInput,
  groupId,
  policyError,
} from '@/features/lib/ptransfer/password'
import { probeServers, type DropServerStatus } from '@/features/lib/ptransfer/servers'
import { sendTransferInvite } from '@/features/lib/pchat/invites'
import { listFriends, type Friend } from '@/features/lib/social/api'
import {
  normalizeTransferInvite,
  takePendingTransferInvite,
  type TransferInvite,
} from '@/features/lib/social/transfer-invite'
import {
  UploadController,
  createSession,
  submitVerifier,
  type UploadState,
} from '@/features/lib/ptransfer/upload'
import './ptransfer-page.css'

const ABSOLUTE_TTL_MS = 60 * 60 * 1000
const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'

function generateTransferPassword(length = 24): string {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const bytes = crypto.getRandomValues(new Uint8Array(length))
    const candidate = Array.from(bytes, (byte) => PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length]).join('')
    if (!policyError(candidate, '')) return candidate
  }
  return Array.from(crypto.getRandomValues(new Uint8Array(length)), (byte) => PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length]).join('')
}

type Mode = 'send' | 'receive'

type Ticket = { id: string; token: string; at: number }

export default function PTransferPage() {
  const { user } = useAccount()
  const [mode, setMode] = useState<Mode>('send')
  const [servers, setServers] = useState<DropServerStatus[]>([])
  const [server, setServer] = useState('')

  const [file, setFile] = useState<File | null>(null)
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [trouble, setTrouble] = useState('')

  const [ticket, setTicket] = useState<Ticket | null>(null)
  const [upload, setUpload] = useState<UploadState | null>(null)
  const uploadRef = useRef<UploadController | null>(null)

  const [code, setCode] = useState('')
  const [receivePassword, setReceivePassword] = useState('')
  const [download, setDownload] = useState<DownloadState | null>(null)
  const [claimedName, setClaimedName] = useState('')
  const [claimedSize, setClaimedSize] = useState(0)
  const downloadRef = useRef<DownloadController | null>(null)

  const [friends, setFriends] = useState<Friend[]>([])
  const [friendsState, setFriendsState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [quickSent, setQuickSent] = useState<Record<string, boolean>>({})
  const [quickSending, setQuickSending] = useState('')
  const [quickError, setQuickError] = useState('')
  const [pendingInvite, setPendingInvite] = useState<TransferInvite | null>(() =>
    takePendingTransferInvite(),
  )
  const handledInvite = useRef<TransferInvite | null>(null)

  useEffect(() => {
    let alive = true
    void probeServers().then((list) => {
      if (!alive) return
      setServers(list)
      setServer((current) => current || list.find((item) => item.online)?.url || list[0]?.url || '')
    })
    return () => {
      alive = false
    }
  }, [])

  useEffect(
    () => () => {
      uploadRef.current?.cancel()
      downloadRef.current?.cancel()
    },
    [],
  )

  useEffect(() => {
    function onJoin(event: Event) {
      const invite = normalizeTransferInvite((event as CustomEvent).detail)
      if (!invite) return
      event.preventDefault()
      setPendingInvite(invite)
    }
    window.addEventListener('plu:ptransfer-join', onJoin)
    return () => window.removeEventListener('plu:ptransfer-join', onJoin)
  }, [])

  const userUid = user?.uid ?? ''
  useEffect(() => {
    if (!userUid) {
      setFriends([])
      setFriendsState('idle')
      setQuickSent({})
      return undefined
    }
    let alive = true
    setFriendsState('loading')
    setQuickError('')
    setQuickSent({})
    listFriends(userUid)
      .then((list) => {
        if (!alive) return
        setFriends(list)
        setFriendsState('ready')
      })
      .catch((error: unknown) => {
        if (!alive) return
        setFriends([])
        setFriendsState('error')
        setQuickError(error instanceof Error ? error.message : 'Could not load your members.')
      })
    return () => {
      alive = false
    }
  }, [userUid])

  const rule = useMemo(
    () => (password ? policyError(password, ticket?.id ?? '') : null),
    [password, ticket?.id],
  )
  const mismatch = again.length > 0 && password !== again
  const canSend = Boolean(user && file && server && password && !rule && !mismatch && !busy)
  const canJoin = Boolean(server && code.length === 6 && receivePassword && !busy)

  function retitle(next: Mode) {
    setMode(next)
    setTrouble('')
  }

  async function openTicket() {
    if (!user || !file || !server) return
    setTrouble('')
    setBusy(true)
    try {
      const created = await createSession(server, file, user.idToken)
      const key = await deriveKey(password, created.id)
      await submitVerifier(server, created.id, created.token, key)
      const controller = new UploadController(server, created.id, created.token, file, setUpload)
      uploadRef.current = controller
      setUpload(controller.state)
      setTicket({ ...created, at: Date.now() })
      controller.connect()
    } catch (error) {
      setTrouble(error instanceof Error ? error.message : 'Could not open the transfer.')
    } finally {
      setBusy(false)
    }
  }

  const joinWith = useCallback(
    async (rawCode: string, rawPassword: string) => {
      const nextCode = formatIdInput(rawCode)
      if (!server || nextCode.length !== 6 || !rawPassword) return
      setMode('receive')
      setCode(nextCode)
      setReceivePassword(rawPassword)
      setTrouble('')
      setBusy(true)
      try {
        const key = await deriveKey(rawPassword, nextCode)
        const claimed = await claimSession(server, nextCode, key)
        setClaimedName(claimed.meta.name)
        setClaimedSize(claimed.meta.size)
        const controller = new DownloadController(server, nextCode, claimed.token, claimed.meta, setDownload)
        downloadRef.current = controller
        setDownload(controller.state)
        controller.connect()
      } catch (error) {
        setTrouble(error instanceof Error ? error.message : "No such transfer, or the password didn't work.")
      } finally {
        setBusy(false)
      }
    },
    [server],
  )

  const join = useCallback(() => joinWith(code, receivePassword), [joinWith, code, receivePassword])

  useEffect(() => {
    if (!pendingInvite || !server) return
    if (handledInvite.current === pendingInvite) return
    const invite = pendingInvite
    handledInvite.current = invite
    setPendingInvite(null)
    if (Date.now() >= invite.expiresAt) {
      setMode('receive')
      setTrouble('That transfer invite has expired.')
      return
    }
    void joinWith(invite.transferId, invite.password)
  }, [pendingInvite, server, joinWith])

  async function quickSend(friend: Friend) {
    if (!user || quickSending || busy) return
    if (!file) {
      setQuickError('Choose a file first.')
      return
    }
    const targetServer =
      servers.find((item) => item.url === server && item.online)?.url ||
      servers.find((item) => item.online)?.url ||
      server
    if (!targetServer) {
      setQuickError('No transfer server is online. Try again in a moment.')
      return
    }
    setQuickError('')
    setQuickSending(friend.uid)
    try {
      let activeTicket = ticket
      let secret = password
      if (!activeTicket) {
        setBusy(true)
        secret = generateTransferPassword()
        const created = await createSession(targetServer, file, user.idToken)
        const key = await deriveKey(secret, created.id)
        await submitVerifier(targetServer, created.id, created.token, key)
        const controller = new UploadController(targetServer, created.id, created.token, file, setUpload)
        uploadRef.current?.cancel()
        uploadRef.current = controller
        setUpload(controller.state)
        activeTicket = { ...created, at: Date.now() }
        setTicket(activeTicket)
        setPassword(secret)
        if (targetServer !== server) setServer(targetServer)
        controller.connect()
      }
      await sendTransferInvite({
        uid: user.uid,
        peerUid: friend.uid,
        transferId: activeTicket.id,
        password: secret,
        fileName: file.name,
        fileSize: file.size,
        expiresAt: activeTicket.at + ABSOLUTE_TTL_MS,
      })
      setQuickSent((current) => ({ ...current, [friend.uid]: true }))
    } catch (error) {
      setQuickError(error instanceof Error ? error.message : 'Could not send that invite.')
    } finally {
      setQuickSending('')
      setBusy(false)
    }
  }

  function resetSend() {
    uploadRef.current?.cancel()
    uploadRef.current = null
    setTicket(null)
    setUpload(null)
    setFile(null)
    setPassword('')
    setAgain('')
    setTrouble('')
    setQuickError('')
    setQuickSent({})
  }

  function resetReceive() {
    downloadRef.current?.cancel()
    downloadRef.current = null
    setDownload(null)
    setCode('')
    setReceivePassword('')
    setClaimedName('')
    setClaimedSize(0)
    setTrouble('')
  }

  return (
    <div className="ptransfer-page">
      <div className="ptransfer-page__body">
        <aside className="ptransfer-page__rail">
          <p className="ptransfer-page__label">transfer</p>
          <nav className="ptransfer-page__nav" role="tablist" aria-label="Transfer direction">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'send'}
              className={mode === 'send' ? 'is-active' : ''}
              onClick={() => retitle('send')}
            >
              send
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'receive'}
              className={mode === 'receive' ? 'is-active' : ''}
              onClick={() => retitle('receive')}
            >
              receive
            </button>
          </nav>

          <p className="ptransfer-page__label">server</p>
          <div className="ptransfer-page__servers">
            {servers.length === 0 && <p className="ptransfer-page__hint">Looking for servers…</p>}
            {servers.map((item) => (
              <button
                key={item.url}
                type="button"
                className={`ptransfer-page__server${item.url === server ? ' is-active' : ''}`}
                onClick={() => setServer(item.url)}
              >
                <span className="ptransfer-page__server-name">{item.label}</span>
                <span className={`ptransfer-page__server-state${item.online ? ' is-online' : ''}`}>
                  {serverState(item)}
                </span>
              </button>
            ))}
          </div>
        </aside>

        <main className="ptransfer-page__main">
          <header className="ptransfer-page__head">
            <h1 className="ptransfer-page__title">{mode === 'send' ? 'send a file' : 'receive a file'}</h1>
            <p className="ptransfer-page__meta">one file · live · nothing stored</p>
          </header>

          <section className="ptransfer-page__panel">
            {mode === 'send' ? (
              <SendBody
                file={file}
                onFile={setFile}
                password={password}
                onPassword={setPassword}
                again={again}
                onAgain={setAgain}
                rule={rule}
                mismatch={mismatch}
                signedIn={Boolean(user)}
                canSend={canSend}
                busy={busy}
                ticket={ticket}
                upload={upload}
                friends={friends}
                friendsState={friendsState}
                quickSent={quickSent}
                quickSending={quickSending}
                quickError={quickError}
                onQuickSend={(friend) => void quickSend(friend)}
                onOpen={() => void openTicket()}
                onReset={resetSend}
                controller={() => uploadRef.current}
              />
            ) : (
              <ReceiveBody
                code={code}
                onCode={(value) => setCode(formatIdInput(value))}
                password={receivePassword}
                onPassword={setReceivePassword}
                canJoin={canJoin}
                busy={busy}
                download={download}
                name={claimedName}
                size={claimedSize}
                onJoin={() => void join()}
                onReset={resetReceive}
                controller={() => downloadRef.current}
              />
            )}

            {trouble && <p className="ptransfer-page__status is-error">{trouble}</p>}
          </section>
        </main>
      </div>
    </div>
  )
}

type SendProps = {
  file: File | null
  onFile: (file: File | null) => void
  password: string
  onPassword: (value: string) => void
  again: string
  onAgain: (value: string) => void
  rule: string | null
  mismatch: boolean
  signedIn: boolean
  canSend: boolean
  busy: boolean
  ticket: Ticket | null
  upload: UploadState | null
  friends: Friend[]
  friendsState: 'idle' | 'loading' | 'ready' | 'error'
  quickSent: Record<string, boolean>
  quickSending: string
  quickError: string
  onQuickSend: (friend: Friend) => void
  onOpen: () => void
  onReset: () => void
  controller: () => UploadController | null
}

function SendBody(props: SendProps) {
  const input = useRef<HTMLInputElement>(null)

  if (props.ticket) {
    return (
      <TicketView
        ticket={props.ticket}
        upload={props.upload}
        friends={props.friends}
        friendsState={props.friendsState}
        quickSent={props.quickSent}
        quickSending={props.quickSending}
        quickError={props.quickError}
        quickBusy={props.busy}
        onQuickSend={props.onQuickSend}
        onReset={props.onReset}
        controller={props.controller}
      />
    )
  }

  return (
    <>
      <div className="ptransfer-page__field">
        <span className="ptransfer-page__label">file</span>
        <div className="ptransfer-page__file">
          <div className="ptransfer-page__file-copy">
            <span className="ptransfer-page__file-name">{props.file?.name ?? 'Nothing chosen yet'}</span>
            <span className="ptransfer-page__file-size">
              {props.file ? formatBytes(props.file.size) : 'one file per transfer'}
            </span>
          </div>
          <button type="button" className="ptransfer-page__picker" onClick={() => input.current?.click()}>
            {props.file ? 'change' : 'choose'}
          </button>
          <input
            ref={input}
            type="file"
            hidden
            onChange={(event) => props.onFile(event.target.files?.[0] ?? null)}
          />
        </div>
      </div>

      {props.signedIn && (
        <div className="ptransfer-page__field">
          <span className="ptransfer-page__label">quick send to a member</span>
          {props.friendsState === 'loading' && <p className="ptransfer-page__hint">Loading members…</p>}
          {props.friendsState === 'error' && (
            <p className="ptransfer-page__hint">{props.quickError || 'Could not load your members.'}</p>
          )}
          {props.friendsState === 'ready' && props.friends.length === 0 && (
            <p className="ptransfer-page__hint">No members yet. Add someone on the Members page first.</p>
          )}
          {props.friends.length > 0 && (
            <div className="ptransfer-page__friends">
              {props.friends.map((friend) => {
                const sent = Boolean(props.quickSent[friend.uid])
                const sending = props.quickSending === friend.uid
                const waiting = !props.file
                return (
                  <button
                    key={friend.uid}
                    type="button"
                    className={`ptransfer-page__friend${sent ? ' is-sent' : ''}`}
                    disabled={sending || sent || props.busy || Boolean(props.quickSending) || waiting}
                    onClick={() => props.onQuickSend(friend)}
                  >
                    <span className="ptransfer-page__friend-copy">
                      <span className="ptransfer-page__friend-name">
                        {friend.name || friend.handle || 'Member'}
                      </span>
                      <span className="ptransfer-page__friend-handle">@{friend.handle}</span>
                    </span>
                    <span className="ptransfer-page__friend-state">
                      {sent ? 'sent' : sending ? 'sending…' : waiting ? 'choose file first' : 'send'}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
          {props.quickError && props.friendsState !== 'error' && (
            <p className="ptransfer-page__hint">{props.quickError}</p>
          )}
        </div>
      )}

      {props.signedIn && <div className="ptransfer-page__divider">or send with a code</div>}

      <div className="ptransfer-page__field">
        <label className="ptransfer-page__label" htmlFor="ptransfer-password">
          password for this transfer
        </label>
        <input
          id="ptransfer-password"
          className="ptransfer-page__input"
          type="password"
          autoComplete="new-password"
          spellCheck={false}
          placeholder={`at least ${MIN_LENGTH} characters`}
          maxLength={MAX_LENGTH}
          value={props.password}
          onChange={(event) => props.onPassword(event.target.value)}
        />
        {props.rule && <span className="ptransfer-page__hint">{props.rule}</span>}
      </div>

      <div className="ptransfer-page__field">
        <label className="ptransfer-page__label" htmlFor="ptransfer-again">
          again
        </label>
        <input
          id="ptransfer-again"
          className="ptransfer-page__input"
          type="password"
          autoComplete="new-password"
          spellCheck={false}
          placeholder="same again"
          maxLength={MAX_LENGTH}
          value={props.again}
          onChange={(event) => props.onAgain(event.target.value)}
        />
        {props.mismatch && <span className="ptransfer-page__hint">Those two do not match.</span>}
      </div>

      <div className="ptransfer-page__actions">
        <button type="button" className="ptransfer-page__primary" disabled={!props.canSend} onClick={props.onOpen}>
          open transfer
        </button>
      </div>

      {!props.signedIn && <p className="ptransfer-page__note">Sign in to send a file.</p>}
    </>
  )
}

function TicketView({
  ticket,
  upload,
  friends,
  friendsState,
  quickSent,
  quickSending,
  quickError,
  quickBusy,
  onQuickSend,
  onReset,
  controller,
}: {
  ticket: Ticket
  upload: UploadState | null
  friends: Friend[]
  friendsState: 'idle' | 'loading' | 'ready' | 'error'
  quickSent: Record<string, boolean>
  quickSending: string
  quickError: string
  quickBusy: boolean
  onQuickSend: (friend: Friend) => void
  onReset: () => void
  controller: () => UploadController | null
}) {
  const left = useCountdown(ticket.at)
  const phase = upload?.phase ?? 'waiting'
  const total = upload?.totalBytes ?? 0
  const sent = upload?.sentBytes ?? 0
  const confirmed = upload?.confirmedBytes ?? 0

  return (
    <>
      <div className="ptransfer-page__ticket">
        <span className="ptransfer-page__code">{groupId(ticket.id)}</span>
        <div className="ptransfer-page__ticket-row">
          <span className="ptransfer-page__chip">{formatBytes(total)}</span>
          <span className="ptransfer-page__chip">expires in {left}</span>
        </div>
      </div>

      {phase === 'claim' && (
        <div className="ptransfer-page__ask">
          <p className="ptransfer-page__ask-title">Someone wants to receive this.</p>
          <p className="ptransfer-page__ask-copy">They know the id and the password. Allow them in?</p>
          <div className="ptransfer-page__actions">
            <button type="button" className="ptransfer-page__primary" onClick={() => controller()?.confirm()}>
              allow
            </button>
            <button type="button" className="ptransfer-page__ghost" onClick={() => controller()?.deny()}>
              decline
            </button>
          </div>
        </div>
      )}

      {phase === 'sending' && (
        <div className="ptransfer-page__bars">
          <Bar label="Sent" bytes={sent} total={total} tone="sent" />
          <Bar label="Written by the other side" bytes={confirmed} total={total} />
        </div>
      )}

      <p className="ptransfer-page__status">{sendLine(phase, upload)}</p>

      <div className="ptransfer-page__field">
        <span className="ptransfer-page__label">quick send to a member</span>
        {friendsState === 'loading' && <p className="ptransfer-page__hint">Loading members…</p>}
        {friendsState === 'error' && (
          <p className="ptransfer-page__hint">{quickError || 'Could not load your members.'}</p>
        )}
        {friendsState === 'ready' && friends.length === 0 && (
          <p className="ptransfer-page__hint">No members yet. Add someone on the Members page first.</p>
        )}
        {friends.length > 0 && (
          <div className="ptransfer-page__friends">
            {friends.map((friend) => {
              const sent = Boolean(quickSent[friend.uid])
              const sending = quickSending === friend.uid
              return (
                <button
                  key={friend.uid}
                  type="button"
                  className={`ptransfer-page__friend${sent ? ' is-sent' : ''}`}
                  disabled={sending || sent || quickBusy || Boolean(quickSending)}
                  onClick={() => onQuickSend(friend)}
                >
                  <span className="ptransfer-page__friend-copy">
                    <span className="ptransfer-page__friend-name">
                      {friend.name || friend.handle || 'Member'}
                    </span>
                    <span className="ptransfer-page__friend-handle">@{friend.handle}</span>
                  </span>
                  <span className="ptransfer-page__friend-state">
                    {sent ? 'sent' : sending ? 'sending…' : 'send'}
                  </span>
                </button>
              )
            })}
          </div>
        )}
        {quickError && friendsState !== 'error' && (
          <p className="ptransfer-page__hint">{quickError}</p>
        )}
      </div>

      <div className="ptransfer-page__actions">
        <button type="button" className="ptransfer-page__ghost" onClick={onReset}>
          {phase === 'done' ? 'start another' : 'cancel transfer'}
        </button>
      </div>
    </>
  )
}

type ReceiveProps = {
  code: string
  onCode: (value: string) => void
  password: string
  onPassword: (value: string) => void
  canJoin: boolean
  busy: boolean
  download: DownloadState | null
  name: string
  size: number
  onJoin: () => void
  onReset: () => void
  controller: () => DownloadController | null
}

function ReceiveBody(props: ReceiveProps) {
  const phase = props.download?.phase ?? null
  const total = props.download?.totalBytes ?? props.size
  const received = props.download?.receivedBytes ?? 0
  const joined = phase !== null

  if (joined) {
    return (
      <>
        <div className="ptransfer-page__ticket">
          <span className="ptransfer-page__code">{groupId(props.code)}</span>
          <div className="ptransfer-page__ticket-row">
            <span className="ptransfer-page__chip">{props.name || 'file'}</span>
            <span className="ptransfer-page__chip">{formatBytes(total)}</span>
          </div>
        </div>

        {phase === 'joined' && (
          <div className="ptransfer-page__ask">
            <p className="ptransfer-page__ask-title">Save {props.name} to this device?</p>
            <p className="ptransfer-page__ask-copy">
              The sender is waiting. Your browser will ask where to put it once you agree.
            </p>
            <div className="ptransfer-page__actions">
              <button
                type="button"
                className="ptransfer-page__primary"
                onClick={() => void props.controller()?.start()}
              >
                save it
              </button>
              <button type="button" className="ptransfer-page__ghost" onClick={props.onReset}>
                leave
              </button>
            </div>
          </div>
        )}

        {phase === 'receiving' && <Bar label="Written" bytes={received} total={total} />}

        <p className="ptransfer-page__status">{receiveLine(phase, props.download)}</p>

        {phase !== 'joined' && (
          <div className="ptransfer-page__actions">
            <button type="button" className="ptransfer-page__ghost" onClick={props.onReset}>
              {phase === 'done' ? 'receive another' : 'leave'}
            </button>
          </div>
        )}
      </>
    )
  }

  return (
    <>
      <div className="ptransfer-page__field">
        <label className="ptransfer-page__label" htmlFor="ptransfer-id">
          transfer id
        </label>
        <input
          id="ptransfer-id"
          className="ptransfer-page__input is-code"
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          placeholder="ABC-123"
          maxLength={6}
          value={props.code}
          onChange={(event) => props.onCode(event.target.value)}
        />
      </div>

      <div className="ptransfer-page__field">
        <label className="ptransfer-page__label" htmlFor="ptransfer-receive-password">
          password
        </label>
        <input
          id="ptransfer-receive-password"
          className="ptransfer-page__input"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="the one they told you"
          maxLength={MAX_LENGTH}
          value={props.password}
          onChange={(event) => props.onPassword(event.target.value)}
        />
      </div>

      <div className="ptransfer-page__actions">
        <button type="button" className="ptransfer-page__primary" disabled={!props.canJoin} onClick={props.onJoin}>
          join transfer
        </button>
      </div>
    </>
  )
}

function serverState(status: DropServerStatus | null | undefined) {
  if (!status) return 'locating'
  if (!status.online) return 'offline'
  return status.queueDepth ? `${status.queueDepth} waiting` : 'free'
}

function Bar({
  label,
  bytes,
  total,
  tone,
}: {
  label: string
  bytes: number
  total: number
  tone?: 'sent'
}) {
  const pct = total > 0 ? Math.min(100, Math.round((bytes / total) * 100)) : 0
  return (
    <div className="ptransfer-page__bar-row">
      <div className="ptransfer-page__bar-head">
        <span>{label}</span>
        <span>
          {formatBytes(bytes)} / {formatBytes(total)}
        </span>
      </div>
      <div className="ptransfer-page__bar">
        <div
          className={`ptransfer-page__bar-fill${tone === 'sent' ? ' is-sent' : ''}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

function useCountdown(from: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const left = Math.max(0, ABSOLUTE_TTL_MS - (now - from))
  const minutes = Math.floor(left / 60_000)
  const seconds = Math.floor((left % 60_000) / 1000)
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function sendLine(phase: UploadState['phase'], state: UploadState | null) {
  switch (phase) {
    case 'waiting':
      return 'Waiting for someone to open it.'
    case 'claim':
      return 'Someone is joining.'
    case 'awaiting-receiver':
      return 'Allowed. Waiting for them to accept the file.'
    case 'queued':
      return `In line · ${state?.position ?? 1} of ${state?.position ?? 1} · ${formatEta(state?.etaHigh ?? 0)}`
    case 'sending':
      return 'Sending. Nothing is stored, so this only works while you both stay open.'
    case 'done':
      return 'Delivered. They have every byte.'
    case 'error':
      return state?.message || 'The transfer stopped.'
    default:
      return ''
  }
}

function receiveLine(phase: DownloadState['phase'] | null, state: DownloadState | null) {
  switch (phase) {
    case 'awaiting-host':
      return 'Waiting for the sender to allow you in.'
    case 'joined':
      return 'The sender allowed you in.'
    case 'queued':
      return `In line · position ${state?.position ?? 1} · ${formatEta(state?.etaHigh ?? 0)}`
    case 'receiving':
      return 'Receiving.'
    case 'done':
      return 'Saved.'
    case 'declined':
      return 'The sender declined this transfer.'
    case 'error':
      return state?.message || 'The transfer stopped.'
    default:
      return ''
  }
}
