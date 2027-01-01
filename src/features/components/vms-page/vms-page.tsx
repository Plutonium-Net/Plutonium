import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import AdGate from '@/features/components/ad-gate/ad-gate'
import ProfileAvatar from '@/features/components/profile-avatar/profile-avatar'
import { usePresenceActivity } from '@/features/hooks/use-presence-activity'
import { openVmChannel, sendVmInvite, type VmChannel } from '@/features/lib/pchat/invites'
import { currentSession, onAuthChange, type CloudUser } from '@/lib/cloud-store'
import { useHideCursor } from '@/lib/custom-cursor'
import { listFriends, type Friend } from '@/features/lib/social/api'
import {
  isVmSessionKicked,
  markVmSessionKicked,
  normalizeVmInvite,
  takePendingVmInvite,
  type VmInvite,
  type VmSignal,
} from '@/features/lib/social/vm-invite'
import { SESSION_SECONDS, clock, createVmSession, endVmSession, type VmSession } from '@/features/lib/vms'
import './vms-page.css'

type Phase = 'idle' | 'starting' | 'active'
type InvitedFriend = Pick<Friend, 'uid' | 'handle' | 'name' | 'photoUrl'>

const CHANNEL_SKEW_MS = 5 * 60_000
const VM_POLL_MS = 2000

export default function VmsPage({ autostart = false }: { autostart?: boolean }) {
  const [user, setUser] = useState<CloudUser | null>(() => currentSession())
  const [phase, setPhase] = useState<Phase>('idle')
  const [session, setSession] = useState<VmSession | null>(null)
  const [secondsLeft, setSecondsLeft] = useState(SESSION_SECONDS)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [gate, setGate] = useState(false)
  const [guest, setGuest] = useState<VmInvite | null>(null)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [friends, setFriends] = useState<Friend[]>([])
  const [friendsLoading, setFriendsLoading] = useState(false)
  const [inviteError, setInviteError] = useState('')
  const [invitingUid, setInvitingUid] = useState('')
  const [invitedFriends, setInvitedFriends] = useState<Record<string, InvitedFriend>>({})
  const [activeGuest, setActiveGuest] = useState<InvitedFriend | null>(null)
  const [kicking, setKicking] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const hostChannelsRef = useRef(new Map<string, Promise<VmChannel>>())
  const hostSinceRef = useRef(new Map<string, number>())
  const guestChannelRef = useRef<{ key: string; promise: Promise<VmChannel> } | null>(null)
  const guestSinceRef = useRef(0)

  const hosting = phase === 'active' && Boolean(session) && !guest
  const sharing = Boolean(guest)
  const live = hosting || sharing
  useHideCursor(live, 'vms')

  usePresenceActivity(
    live && guest
      ? {
          kind: 'vm',
          id: guest.sessionId || 'shared-vm',
          title: guest.hostName ? `${guest.hostName}'s virtual machine` : 'Shared virtual machine',
          role: 'guest',
          ...(guest.hostHandle ? { hostHandle: guest.hostHandle } : {}),
        }
      : live && session
        ? { kind: 'vm', id: session.sessionId || 'vm', title: 'Virtual machine', role: 'host' }
        : null,
  )

  useEffect(() => onAuthChange(setUser), [])

  const openHostChannel = useCallback((peerUid: string) => {
    const existing = hostChannelsRef.current.get(peerUid)
    if (existing) return existing
    const account = currentSession()
    if (!account) return Promise.reject(new Error('Sign in first.'))
    const promise = openVmChannel(account.uid, peerUid)
    hostChannelsRef.current.set(peerUid, promise)
    promise.catch(() => {
      if (hostChannelsRef.current.get(peerUid) === promise) hostChannelsRef.current.delete(peerUid)
    })
    return promise
  }, [])

  const openGuestChannel = useCallback((invite: VmInvite) => {
    const account = currentSession()
    if (!account) return null
    const key = `${account.uid}:${invite.hostUid}:${invite.sessionId}`
    const current = guestChannelRef.current
    if (current?.key === key) return current.promise
    const promise = openVmChannel(account.uid, invite.hostUid)
    guestChannelRef.current = { key, promise }
    promise.catch(() => {
      if (guestChannelRef.current?.key === key && guestChannelRef.current.promise === promise) {
        guestChannelRef.current = null
      }
    })
    return promise
  }, [])

  const sendGuestSignal = useCallback(
    (invite: VmInvite, action: 'join' | 'leave') => {
      const account = currentSession()
      if (!account) return
      const channel = openGuestChannel(invite)
      if (!channel) return
      void channel
        .then((open) =>
          open.send({
            action,
            sessionId: invite.sessionId,
            hostUid: invite.hostUid,
            guestUid: account.uid,
          }),
        )
        .catch(() => {})
    },
    [openGuestChannel],
  )

  useEffect(() => {
    if (!live) return
    const timer = window.setInterval(() => setSecondsLeft((value) => Math.max(0, value - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [live, session?.sessionId, guest?.sessionId])

  function start() {
    const account = currentSession()
    if (!account) {
      setNote('Sign in to launch a virtual machine.')
      window.dispatchEvent(new Event('plu:open-account'))
      return
    }
    if (phase === 'starting' || phase === 'active' || gate || guest) return
    setGate(true)
  }

  async function launch() {
    const account = currentSession()
    if (!account) return
    setPhase('starting')
    setError('')
    setNote('')
    try {
      const created = await createVmSession(account.idToken)
      setSession(created)
      setSecondsLeft(SESSION_SECONDS)
      setInvitedFriends({})
      setActiveGuest(null)
      setKicking(false)
      hostChannelsRef.current.clear()
      hostSinceRef.current.clear()
      guestChannelRef.current = null
      setPhase('active')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The session could not be created')
      setPhase('idle')
    }
  }

  async function stop(auto = false) {
    if (guest) {
      const leaving = guest
      sendGuestSignal(leaving, 'leave')
      guestChannelRef.current = null
      setGuest(null)
      setSecondsLeft(SESSION_SECONDS)
      setNote('Left the shared VM.')
      return
    }
    const ending = session
    hostChannelsRef.current.clear()
    hostSinceRef.current.clear()
    setInvitedFriends({})
    setActiveGuest(null)
    setKicking(false)
    setPhase('idle')
    setSession(null)
    setSecondsLeft(SESSION_SECONDS)
    setNote(auto ? 'Session ended automatically after fifteen minutes.' : 'Session ended.')
    await endVmSession(ending?.sessionId ?? null, currentSession()?.idToken ?? null)
  }

  useEffect(() => {
    if (!live || secondsLeft > 0) return
    if (guest) {
      const ended = guest
      sendGuestSignal(ended, 'leave')
      guestChannelRef.current = null
      setGuest(null)
      setSecondsLeft(SESSION_SECONDS)
      setNote('That shared VM session ended.')
      return
    }
    if (phase === 'active') void stop(true)
  }, [live, secondsLeft, guest, phase, sendGuestSignal])

  const joinGuest = useCallback(
    (invite: VmInvite) => {
      if (phase === 'active' || phase === 'starting' || session) {
        setNote('End your current VM session before joining a member’s VM.')
        return
      }
      if (Date.now() >= invite.expiresAt) {
        setNote('This VM invite has expired.')
        return
      }
      if (isVmSessionKicked(invite.sessionId)) {
        setNote('You were removed from that shared VM.')
        return
      }
      setGuest(invite)
      setInviteOpen(false)
      setError('')
      setNote('')
      setSecondsLeft(Math.max(1, Math.ceil((invite.expiresAt - Date.now()) / 1000)))
      guestSinceRef.current = Date.now() - CHANNEL_SKEW_MS
      sendGuestSignal(invite, 'join')
    },
    [phase, session, sendGuestSignal],
  )

  useEffect(() => {
    const pending = takePendingVmInvite()
    if (pending) joinGuest(pending)
    function onJoin(event: Event) {
      const invite = normalizeVmInvite((event as CustomEvent).detail)
      if (!invite) return
      event.preventDefault()
      joinGuest(invite)
    }
    window.addEventListener('plu:vm-join', onJoin)
    return () => window.removeEventListener('plu:vm-join', onJoin)
  }, [joinGuest])

  useEffect(() => {
    if ((!hosting || activeGuest) && inviteOpen) setInviteOpen(false)
  }, [hosting, activeGuest, inviteOpen])

  useEffect(() => {
    if (!hosting || !session) return
    const account = currentSession()
    if (!account) return
    const hostUid = account.uid
    const peerUids = Object.keys(invitedFriends)
    if (!peerUids.length) return
    const sessionId = session.sessionId || session.embedUrl
    let alive = true
    let currentGuest = activeGuest

    async function poll() {
      for (const peerUid of peerUids) {
        if (!alive) return
        const friend = invitedFriends[peerUid]
        if (!friend) continue
        let channel: VmChannel
        try {
          channel = await openHostChannel(peerUid)
        } catch {
          continue
        }
        if (!alive) return
        const since = hostSinceRef.current.get(peerUid) ?? Date.now() - CHANNEL_SKEW_MS
        let signals: VmSignal[]
        try {
          signals = await channel.load(since)
        } catch {
          continue
        }
        if (!alive) return
        if (signals.length) {
          hostSinceRef.current.set(peerUid, Math.max(since, ...signals.map((signal) => signal.at)))
        }
        for (const signal of signals) {
          if (signal.sessionId !== sessionId || signal.hostUid !== hostUid || signal.guestUid !== peerUid) {
            continue
          }
          const label = friend.name || friend.handle || 'Your guest'
          if (signal.action === 'join') {
            if (currentGuest?.uid === peerUid) continue
            if (currentGuest) {
              void channel
                .send({ action: 'kick', sessionId, hostUid, guestUid: peerUid })
                .catch(() => {})
              continue
            }
            currentGuest = friend
            setActiveGuest(friend)
            setInviteOpen(false)
            setNote(`${label} joined your VM.`)
          } else if (signal.action === 'leave') {
            if (currentGuest?.uid !== peerUid) continue
            currentGuest = null
            setActiveGuest(null)
            setInvitedFriends((current) => {
              if (!current[peerUid]) return current
              const next = { ...current }
              delete next[peerUid]
              return next
            })
            hostSinceRef.current.delete(peerUid)
            setNote(`${label} left your VM.`)
          }
        }
      }
    }

    void poll()
    const timer = window.setInterval(() => void poll(), VM_POLL_MS)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [hosting, session, invitedFriends, activeGuest, openHostChannel])

  useEffect(() => {
    if (!guest) return
    const account = currentSession()
    if (!account) return
    const guestUid = account.uid
    const invite = guest
    let alive = true

    async function poll() {
      try {
        const channel = await openGuestChannel(invite)
        if (!channel || !alive) return
        const since = guestSinceRef.current
        const signals = await channel.load(since)
        if (!alive) return
        if (signals.length) {
          guestSinceRef.current = Math.max(since, ...signals.map((signal) => signal.at))
        }
        const kick = signals.find(
          (signal) =>
            signal.action === 'kick' &&
            signal.sessionId === invite.sessionId &&
            signal.hostUid === invite.hostUid &&
            signal.guestUid === guestUid,
        )
        if (!kick) return
        markVmSessionKicked(invite.sessionId)
        guestChannelRef.current = null
        setGuest(null)
        setSecondsLeft(SESSION_SECONDS)
        setNote('The host removed you from the shared VM.')
      } catch {
        // Keep polling while the guest is in the VM.
      }
    }

    void poll()
    const timer = window.setInterval(() => void poll(), VM_POLL_MS)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [guest, openGuestChannel])

  useEffect(() => {
    if (!inviteOpen) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !invitingUid) setInviteOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [inviteOpen, invitingUid])

  useEffect(() => {
    if (!autostart || guest) return
    void start()
  }, [autostart, guest])

  async function openInvite() {
    const account = currentSession()
    if (!account) {
      setNote('Sign in to invite a member.')
      return
    }
    if (!hosting || !session || activeGuest) return
    setInviteOpen(true)
    setInviteError('')
    setFriendsLoading(true)
    try {
      setFriends(await listFriends(account.uid))
    } catch (err) {
      setFriends([])
      setInviteError(err instanceof Error ? err.message : 'Could not load your members.')
    } finally {
      setFriendsLoading(false)
    }
  }

  async function inviteFriend(friend: Friend) {
    const account = currentSession()
    if (!account || !hosting || !session || invitingUid || activeGuest) return
    if (secondsLeft <= 0) {
      setInviteError('This VM session is ending.')
      return
    }
    setInvitingUid(friend.uid)
    setInviteError('')
    try {
      await sendVmInvite({
        uid: account.uid,
        peerUid: friend.uid,
        sessionId: session.sessionId || session.embedUrl,
        embedUrl: session.embedUrl,
        expiresAt: Date.now() + secondsLeft * 1000,
      })
      const invited: InvitedFriend = {
        uid: friend.uid,
        name: friend.name,
        handle: friend.handle,
        photoUrl: friend.photoUrl,
      }
      setInvitedFriends((current) => ({ ...current, [friend.uid]: invited }))
      hostSinceRef.current.set(friend.uid, Date.now() - CHANNEL_SKEW_MS)
      setInviteOpen(false)
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Could not send that invite.')
    } finally {
      setInvitingUid('')
    }
  }

  async function kickGuest() {
    const account = currentSession()
    if (!account || !hosting || !session || !activeGuest || kicking) return
    const target = activeGuest
    const sessionId = session.sessionId || session.embedUrl
    setKicking(true)
    setError('')
    setNote('')
    try {
      const channel = await openHostChannel(target.uid)
      await channel.send({ action: 'kick', sessionId, hostUid: account.uid, guestUid: target.uid })
      setActiveGuest((current) => (current?.uid === target.uid ? null : current))
      setInvitedFriends((current) => {
        if (!current[target.uid]) return current
        const next = { ...current }
        delete next[target.uid]
        return next
      })
      hostSinceRef.current.delete(target.uid)
      setNote(`Removed ${target.name || target.handle || 'your guest'} from this VM.`)
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Could not kick your guest.')
    } finally {
      setKicking(false)
    }
  }

  function fullscreen() {
    const stage = stageRef.current
    if (!stage) return
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void stage.requestFullscreen?.().catch(() => {})
  }

  const active = live
  const starting = phase === 'starting'
  const expiring = live && secondsLeft <= 60
  const stageUrl = guest ? guest.embedUrl : session?.embedUrl

  return (
    <div className="vms-page">
      {gate && (
        <AdGate
          kind="vm"
          label="your virtual machine"
          onDone={() => {
            setGate(false)
            void launch()
          }}
        />
      )}
      {inviteOpen &&
        createPortal(
          <div
            className="vms-invite-backdrop"
            role="presentation"
            onClick={() => {
              if (!invitingUid) setInviteOpen(false)
            }}
          >
            <div
              className="vms-invite-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="vms-invite-title"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="vms-invite-head">
                <div>
                  <h3 id="vms-invite-title">Invite a member</h3>
                  <p>Choose a member to control this VM with you.</p>
                </div>
                <button
                  type="button"
                  className="vms-invite-close"
                  aria-label="Close invite list"
                  disabled={Boolean(invitingUid)}
                  onClick={() => setInviteOpen(false)}
                >
                  ×
                </button>
              </div>
              {inviteError && <p className="vms-invite-error">{inviteError}</p>}
              <div className="vms-invite-list">
                {friendsLoading ? (
                  <div className="vms-invite-loading" role="status" aria-label="Loading members">
                    <img className="vms-invite-spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
                  </div>
                ) : friends.length === 0 ? (
                  <p className="vms-invite-note">No members yet. Add someone from the Members page first.</p>
                ) : (
                  friends.map((friend) => {
                    const isInvited = Boolean(invitedFriends[friend.uid])
                    const sending = invitingUid === friend.uid
                    return (
                      <button
                        key={friend.uid}
                        type="button"
                        className={`vms-invite-friend${isInvited ? ' is-invited' : ''}`}
                        disabled={Boolean(invitingUid) || isInvited}
                        onClick={() => void inviteFriend(friend)}
                      >
                        <ProfileAvatar
                          photoUrl={friend.photoUrl}
                          name={friend.name}
                          handle={friend.handle}
                          size={34}
                        />
                        <span className="vms-invite-friend-text">
                          <span className="vms-invite-friend-name">{friend.name || friend.handle}</span>
                          <span className="vms-invite-friend-handle">@{friend.handle}</span>
                        </span>
                        <span className="vms-invite-friend-action">
                          {isInvited ? 'Invited' : sending ? 'Sending…' : 'Invite'}
                        </span>
                      </button>
                    )
                  })
                )}
              </div>
              <p className="vms-invite-note">
                The invite is sent in your chat. They can accept it there or from the notification.
              </p>
            </div>
          </div>,
          document.body,
        )}
      <div className="vms-page__scroll">
        <div className="vms-page__inner">
        <header className="vms-page__head">
          <h1 className="vms-page__title">vms</h1>
          <p className="vms-page__meta">A temporary cloud browser, wiped when the session ends.</p>
        </header>

        <div className="vms-page__stack">
        <div className="vms-stage" ref={stageRef}>
            <div className="vms-stage__remote">
              {active && stageUrl ? (
                <iframe
                  className="vms-stage__frame"
                  src={stageUrl}
                  title={sharing ? 'Shared virtual machine' : 'Virtual machine'}
                  allow="camera; microphone; autoplay; fullscreen; clipboard-read; clipboard-write; display-capture"
                  allowFullScreen
                />
              ) : (
                <div className="vms-empty">
                  <span className="vms-empty__mark">
                    <VmMark size={40} />
                  </span>
                  <span className="vms-empty__title">
                    {starting
                      ? 'Creating remote session…'
                      : error
                        ? 'The session could not start'
                        : 'No browser session running'}
                  </span>
                  <span className="vms-empty__subtitle">
                    {starting
                      ? 'The worker is provisioning a temporary browser for you.'
                      : error
                        ? error
                        : user
                          ? 'Start a session below to load your virtual machine here.'
                          : 'Sign in, then start a session below to load your virtual machine here.'}
                  </span>
                  {!user && !starting && (
                    <button
                      type="button"
                      className="vms-btn vms-btn--inline"
                      onClick={() => window.dispatchEvent(new Event('plu:open-account'))}
                    >
                      Sign in
                    </button>
                  )}
                </div>
              )}
            </div>
        </div>

        <div className="vms-controls">
              <div className="vms-status">
                <span className={`vms-status__dot${active ? ' is-live' : ''}`} />
                <span className="vms-status__copy">
                  <span className="vms-status__title">{sharing ? 'Shared VM' : 'Session'}</span>
                  <span className={`vms-status__value${active ? ' is-live' : ''}${expiring ? ' is-warning' : ''}`}>
                    {starting
                      ? 'Creating session…'
                      : sharing
                        ? `${guest?.hostName || 'Member'}'s virtual machine`
                        : hosting
                          ? activeGuest
                            ? `Session active · ${activeGuest.name || activeGuest.handle || 'Guest'}`
                            : 'Session active'
                          : 'No active session'}
                  </span>
                </span>
                {active && (
                  <span className={`vms-timer${expiring ? ' is-warning' : ''}`}>
                    <ClockIcon />
                    {clock(secondsLeft)}
                  </span>
                )}
              </div>

              <div className="vms-actions">
                {hosting && (
                  <button
                    type="button"
                    className="vms-btn"
                    onClick={() => void openInvite()}
                    disabled={secondsLeft <= 0 || Boolean(activeGuest)}
                    title={activeGuest ? 'Kick or wait for your guest to leave before inviting another member.' : undefined}
                  >
                    <InviteIcon />
                    Invite Member
                  </button>
                )}
                {hosting && activeGuest && (
                  <button
                    type="button"
                    className="vms-btn"
                    onClick={() => void kickGuest()}
                    disabled={kicking}
                  >
                    <KickIcon />
                    {kicking ? 'Kicking…' : 'Kick Guest'}
                  </button>
                )}
                <button
                  type="button"
                  className="vms-btn vms-btn--primary"
                  onClick={() => void start()}
                  disabled={starting || active}
                >
                  <PlayIcon />
                  Start Session
                </button>
                {sharing ? (
                  <button type="button" className="vms-btn" onClick={() => void stop()}>
                    <StopIcon />
                    Leave Shared VM
                  </button>
                ) : (
                  <button type="button" className="vms-btn" onClick={() => void stop()} disabled={!hosting}>
                    <StopIcon />
                    End Session
                  </button>
                )}
                <button type="button" className="vms-btn" onClick={fullscreen} disabled={!active}>
                  <ExpandIcon />
                  Fullscreen
                </button>
              </div>
        </div>

        <p className="vms-page__footnote">
          <CloudIcon />
          <span>
            Each session runs in the cloud, expires after fifteen minutes, and ending it destroys the temporary browser.
            Invite one member to share control while it is running. You can remove your guest from the control bar.
          </span>
        </p>

        {(note || error) && <p className="vms-page__message">{error || note}</p>}
        </div>
        </div>
      </div>
    </div>
  )
}

function VmMark({ size = 26 }: { size?: number }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
      <circle cx="50" cy="50" r="40" fill="none" stroke="currentColor" strokeWidth="2.5" opacity=".22" />
      <circle cx="50" cy="50" r="33" fill="none" stroke="currentColor" strokeWidth="3" opacity=".6" />
      <rect x="30" y="33" width="40" height="27" rx="5" fill="none" stroke="currentColor" strokeWidth="5" />
      <path d="M32 41h36" stroke="currentColor" strokeWidth="2.5" opacity=".5" />
      <path d="M45.5 46l4.5 4.5-4.5 4.5" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M52.5 55h4" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M50 60v7" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
      <path d="M42 70h16" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
      <circle cx="78.5" cy="33.5" r="4" fill="currentColor" opacity=".85" />
    </svg>
  )
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5.5l10 6.5-10 6.5z" />
    </svg>
  )
}

function StopIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="7" y="7" width="10" height="10" rx="1.6" />
    </svg>
  )
}

function InviteIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.8 19a5.2 5.2 0 0 1 10.4 0M18 8v6M15 11h6" />
    </svg>
  )
}

function KickIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.8 19a5.2 5.2 0 0 1 10.4 0M16 9l4 4M20 9l-4 4" />
    </svg>
  )
}

function ExpandIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 4H4v5M15 4h5v5M15 20h5v-5M9 20H4v-5" />
    </svg>
  )
}

function CloudIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 18a4 4 0 0 1-.4-7.98A5.5 5.5 0 0 1 17.3 9.2 3.9 3.9 0 0 1 17 18z" />
    </svg>
  )
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5l3 1.8" />
    </svg>
  )
}
