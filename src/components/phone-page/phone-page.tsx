import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSocial } from '@/hooks/use-social'
import { usePresenceMap } from '@/hooks/use-presence'
import { useVoiceCall } from '@/hooks/use-voice-call'
import ProfileAvatar from '@/components/profile-avatar/profile-avatar'
import PresenceLine from '@/components/presence-line/presence-line'
import PluIcon from '@/components/plu-icon/plu-icon'
import type { Friend } from '@/lib/social/api'
import { closeVoiceCall, endVoiceCall, startVoiceCall, toggleVoiceMute } from '@/lib/vc/call-manager'
import './phone-page.css'

function openRoute(href: string) {
  window.dispatchEvent(new CustomEvent('plu:navigate', { detail: href }))
}

function formatDuration(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
}

function sinceLabel(at: number) {
  if (!at) return ''
  return new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
}

function callStatus(phase: string, error: string, connectedAt: number, now: number) {
  switch (phase) {
    case 'starting':
      return 'Starting call…'
    case 'ringing':
      return 'Ringing…'
    case 'joining':
      return 'Joining call…'
    case 'connecting':
      return 'Connecting…'
    case 'active':
      return formatDuration((now - connectedAt) / 1000)
    case 'ended':
      return error || 'Call ended.'
    case 'error':
      return error || 'The call stopped.'
    default:
      return ''
  }
}

export default function PhonePage() {
  const social = useSocial()
  const voiceCall = useVoiceCall()
  const [selectedUid, setSelectedUid] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [now, setNow] = useState(() => Date.now())

  const selected = useMemo(
    () => social.friends.find((member) => member.uid === selectedUid) ?? null,
    [social.friends, selectedUid],
  )
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return social.friends
    return social.friends.filter(
      (member) =>
        member.name.toLowerCase().includes(term) || member.handle.toLowerCase().includes(term),
    )
  }, [social.friends, query])
  const presence = usePresenceMap(social.status === 'ready' ? social.friends.map((member) => member.uid) : [])
  const selectedActivity = selectedUid ? (presence[selectedUid]?.activity ?? null) : null

  const terminal = voiceCall.phase === 'ended' || voiceCall.phase === 'error'
  const callBusy = voiceCall.phase !== 'idle' && !terminal
  const callPeer = voiceCall.peer

  useEffect(() => {
    if (selectedUid && !selected) setSelectedUid(null)
  }, [selectedUid, selected])

  useEffect(() => {
    if (social.status !== 'ready') return
    if (selectedUid) return
    if (social.friends.length > 0) setSelectedUid(social.friends[0].uid)
  }, [social.status, social.friends, selectedUid])

  useEffect(() => {
    if (voiceCall.phase !== 'active') return undefined
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [voiceCall.phase])

  function callMember(member: Pick<Friend, 'uid' | 'name' | 'handle' | 'photoUrl'>) {
    if (callBusy) return
    if (terminal) closeVoiceCall()
    void startVoiceCall({
      peer: {
        uid: member.uid,
        name: member.name || member.handle || 'Member',
        handle: member.handle,
        photoUrl: member.photoUrl,
      },
    })
  }

  function retryCall() {
    if (!callPeer || callBusy) return
    closeVoiceCall()
    void startVoiceCall({ peer: callPeer })
  }

  if (social.status === 'signed-out') return null

  if (social.status === 'loading') {
    return (
      <div className="phone-page phone-page--gate">
        <Gate>
          <div className="phone-page__loader" role="status" aria-label="Opening phone">
            <img className="phone-page__spinner" src="/spinner.svg" alt="" aria-hidden="true" draggable={false} />
          </div>
        </Gate>
      </div>
    )
  }

  if (social.status === 'needs-handle') {
    return (
      <div className="phone-page phone-page--gate">
        <Gate>
          <h2>claim your handle</h2>
          <p>Your @handle is how members find and call you. Claim it first, then come back to the Phone app.</p>
        </Gate>
      </div>
    )
  }

  if (!social.account) {
    return (
      <div className="phone-page phone-page--gate">
        <Gate>
          <p>Could not load your account.</p>
        </Gate>
      </div>
    )
  }

  const status = callStatus(voiceCall.phase, voiceCall.error, voiceCall.connectedAt, now)

  return (
    <div className="phone-page">
      <aside className="phone-page__rail">
        <div className="phone-page__rail-title">
          <span className="phone-page__rail-title-text">
            <PluIcon name="phone" size={15} />
            phone
          </span>
          <span className="phone-page__rail-count">{social.friends.length}</span>
        </div>

        <div className="phone-page__search">
          <PluIcon name="search" size={15} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="search members"
            aria-label="Search members"
            autoCapitalize="off"
            spellCheck={false}
          />
        </div>

        <div className="phone-page__list">
          {filtered.length === 0 ? (
            <p className="phone-page__hint">
              {social.friends.length === 0
                ? 'No members yet. Add someone on the Members page first.'
                : 'No members match that search.'}
            </p>
          ) : (
            filtered.map((member) => {
              const live = callBusy && callPeer?.uid === member.uid
              return (
                <button
                  key={member.uid}
                  type="button"
                  className={`phone-page__row${member.uid === selectedUid ? ' is-active' : ''}`}
                  onClick={() => setSelectedUid(member.uid)}
                >
                  <ProfileAvatar photoUrl={member.photoUrl} name={member.name} handle={member.handle} />
                  <span className="phone-page__row-body">
                    <span className="phone-page__row-name">{member.name || member.handle}</span>
                    <span className="phone-page__sub">@{member.handle}</span>
                    <PresenceLine activity={presence[member.uid]?.activity ?? null} />
                  </span>
                  {live && <span className="phone-page__live">live</span>}
                </button>
              )
            })
          )}
        </div>
      </aside>

      <section className="phone-page__main">
        {voiceCall.phase !== 'idle' && callPeer && (
          <div className={`phone-page__call${terminal ? ' is-ended' : ''}`}>
            <div className="phone-page__call-who">
              <ProfileAvatar
                photoUrl={callPeer.photoUrl}
                name={callPeer.name}
                handle={callPeer.handle}
                size={46}
              />
              <div className="phone-page__call-copy">
                <span className="phone-page__kicker">
                  <PluIcon name="phone" size={13} />
                  {terminal ? 'last call' : 'current call'}
                </span>
                <h2>{callPeer.name}</h2>
                <span className="phone-page__status">
                  {status}
                  {voiceCall.serverLabel && !terminal ? ` · ${voiceCall.serverLabel}` : ''}
                </span>
              </div>
            </div>
            <div className="phone-page__call-actions">
              {terminal ? (
                <>
                  <button type="button" className="phone-page__primary" onClick={retryCall}>
                    <PluIcon name="phone" size={15} />
                    call again
                  </button>
                  <button type="button" className="phone-page__ghost" onClick={closeVoiceCall}>
                    close
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="phone-page__ghost"
                    disabled={voiceCall.phase === 'starting' || voiceCall.phase === 'joining'}
                    onClick={toggleVoiceMute}
                  >
                    <PluIcon name={voiceCall.muted ? 'close' : 'activity'} size={15} />
                    {voiceCall.muted ? 'unmute' : 'mute'}
                  </button>
                  <button type="button" className="phone-page__end" onClick={endVoiceCall}>
                    {voiceCall.phase === 'ringing' ? 'cancel' : 'end call'}
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {selected ? (
          <div className="phone-page__member">
            <div className="phone-page__member-head">
              <ProfileAvatar
                photoUrl={selected.photoUrl}
                name={selected.name}
                handle={selected.handle}
                size={64}
              />
              <div className="phone-page__member-copy">
                <span className="phone-page__kicker">
                  <PluIcon name="friends" size={13} />
                  member
                </span>
                <h2>{selected.name || selected.handle}</h2>
                <p className="phone-page__handle">@{selected.handle}</p>
                <PresenceLine activity={selectedActivity} />
                {selected.since > 0 && (
                  <p className="phone-page__sub">Member since {sinceLabel(selected.since)}</p>
                )}
              </div>
            </div>
            <div className="phone-page__member-actions">
              <button
                type="button"
                className="phone-page__call-btn"
                disabled={callBusy}
                onClick={() => callMember(selected)}
              >
                <PluIcon name="phone" size={16} />
                {callBusy && callPeer?.uid === selected.uid
                  ? voiceCall.phase === 'ringing'
                    ? 'calling…'
                    : 'in call'
                  : 'call'}
              </button>
            </div>
            <p className="phone-page__hint phone-page__member-hint">
              <PluIcon name="shield" size={14} />
              Calls connect to the best online Plutonium voice relay automatically.
            </p>
          </div>
        ) : (
          <div className="phone-page__empty">
            <span className="phone-page__empty-icon">
              <PluIcon name="phone" size={26} />
            </span>
            {social.friends.length === 0 ? (
              <>
                <p>Call your members from here.</p>
                <button type="button" className="phone-page__primary" onClick={() => openRoute('pluto://members')}>
                  <PluIcon name="friends" size={15} />
                  open members
                </button>
              </>
            ) : (
              <>
                <p>Pick a member to start a call.</p>
                <p className="phone-page__hint">Search the list on the left, then press call.</p>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  )
}

function Gate({ children }: { children: ReactNode }) {
  return <div className="phone-page__gate">{children}</div>
}
