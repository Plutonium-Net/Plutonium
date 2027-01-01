import type { ReactNode } from 'react'
import { useSocial } from '@/features/hooks/use-social'
import { usePresenceMap } from '@/features/hooks/use-presence'
import { useVoiceCall } from '@/features/hooks/use-voice-call'
import ProfileAvatar from '@/features/components/profile-avatar/profile-avatar'
import PresenceLine from '@/features/components/presence-line/presence-line'
import PluIcon from '@/features/components/plu-icon/plu-icon'
import type { Friend } from '@/features/lib/social/api'
import { closeVoiceCall, startVoiceCall } from '@/features/lib/vc/call-manager'
import './phone-page.css'

export default function PhonePage() {
  const social = useSocial()
  const voiceCall = useVoiceCall()
  const presence = usePresenceMap(social.status === 'ready' ? social.friends.map((member) => member.uid) : [])

  const terminal = voiceCall.phase === 'ended' || voiceCall.phase === 'error'
  const callBusy = voiceCall.phase !== 'idle' && !terminal
  const callPeer = voiceCall.peer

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

  if (social.status === 'signed-out') {
    return (
      <div className="phone-page phone-page--gate">
        <Gate>
          <h2>calls</h2>
          <p>Sign in to your Plutonium account to call members.</p>
        </Gate>
      </div>
    )
  }

  if (social.status === 'loading') {
    return (
      <div className="phone-page phone-page--gate">
        <Gate>
          <div className="phone-page__loader" role="status" aria-label="Opening calls">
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
          <p>Your @handle is how members find and call you. Claim it first, then come back to Calls.</p>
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

  return (
    <div className="phone-page">
      <p className="phone-page__label">
        people
        <span className="phone-page__count">{social.friends.length}</span>
      </p>

      {social.friends.length === 0 ? (
        <p className="phone-page__hint">No members to call yet. Add someone on the Members tab first.</p>
      ) : (
        <div className="phone-page__grid">
          {social.friends.map((member) => {
            const live = callBusy && callPeer?.uid === member.uid
            return (
              <div key={member.uid} className="phone-page__card">
                <ProfileAvatar photoUrl={member.photoUrl} name={member.name} handle={member.handle} size={56} />
                <span className="phone-page__copy">
                  <span className="phone-page__name">{member.name || member.handle}</span>
                  <span className="phone-page__handle">@{member.handle}</span>
                  <PresenceLine activity={presence[member.uid]?.activity ?? null} />
                </span>
                <button
                  type="button"
                  className={`phone-page__call-btn${live ? ' is-live' : ''}`}
                  disabled={callBusy}
                  title={`Call @${member.handle}`}
                  aria-label={`Call @${member.handle}`}
                  onClick={() => callMember(member)}
                >
                  <PluIcon name="phone" size={17} />
                  <span>{live ? (voiceCall.phase === 'ringing' ? 'calling' : 'in call') : 'call'}</span>
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function Gate({ children }: { children: ReactNode }) {
  return <div className="phone-page__gate">{children}</div>
}
