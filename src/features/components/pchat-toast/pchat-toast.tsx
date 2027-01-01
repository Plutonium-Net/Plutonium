import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import ProfileAvatar from '@/features/components/profile-avatar/profile-avatar'
import { usePchatNotifications } from '@/features/hooks/use-pchat-notifications'
import { acceptChatInvite, isChatInviteExpired, type ChatInvite } from '@/features/lib/social/chat-invite'
import { declineVoiceCall } from '@/features/lib/vc/call-manager'
import './pchat-toast.css'

const AUTO_HIDE_MS = 6500
const INVITE_AUTO_HIDE_MS = 12000
const CALL_AUTO_HIDE_MS = 30000

export default function PchatToast({ hidden = false }: { hidden?: boolean }) {
  const { toast, dismiss } = usePchatNotifications(hidden)

  const invite = toast?.invite

  useEffect(() => {
    if (!toast) return
    const wait = toast.invite
      ? toast.invite.kind === 'call'
        ? CALL_AUTO_HIDE_MS
        : INVITE_AUTO_HIDE_MS
      : AUTO_HIDE_MS
    const timer = window.setTimeout(dismiss, wait)
    return () => window.clearTimeout(timer)
  }, [toast, dismiss])

  if (hidden || !toast) return null

  const expired = invite ? isChatInviteExpired(invite) : false
  const inviteLabel = invite ? inviteKindLabel(invite) : ''
  const inviteLine = invite ? invitePreview(invite) : ''

  function openChat() {
    if (!toast) return
    dismiss()
    window.dispatchEvent(
      new CustomEvent('plu:navigate', {
        detail: `pluto://chat?conv=${encodeURIComponent(toast.convId)}`,
      }),
    )
  }

  function acceptInvite() {
    if (!toast?.invite || isChatInviteExpired(toast.invite)) return
    dismiss()
    acceptChatInvite(toast.invite)
  }

  function closeNotice() {
    if (!toast) return
    const notice = toast.invite
    dismiss()
    if (notice?.kind === 'call') void declineVoiceCall(notice)
  }

  return createPortal(
    <div
      className={`pchat-toast${invite ? ' is-invite' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={
        invite
          ? `${inviteLabel} from ${toast.name}. Accept or open chat.`
          : `New message from ${toast.name}. Open chat.`
      }
      onClick={openChat}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        openChat()
      }}
    >
      <ProfileAvatar photoUrl={toast.photoUrl} name={toast.name} handle={toast.handle} size={36} />
      <span className="pchat-toast__body">
        <span className="pchat-toast__head">
          <span className="pchat-toast__from">
            {invite
              ? invite.kind === 'ptransfer'
                ? `${toast.name} sent you a file`
                : invite.kind === 'call'
                  ? `${toast.name} is calling you`
                  : `${toast.name} invited you`
              : toast.name}
          </span>
          {!invite && toast.handle && <span className="pchat-toast__handle">@{toast.handle}</span>}
        </span>
        <span className="pchat-toast__text">{invite ? inviteLine : toast.text}</span>
      </span>
      {invite && (
        <button
          type="button"
          className="pchat-toast__accept"
          disabled={expired}
          onClick={(event) => {
            event.stopPropagation()
            acceptInvite()
          }}
        >
          {expired ? 'Expired' : 'Accept'}
        </button>
      )}
      <button
        type="button"
        className="pchat-toast__close"
        aria-label={invite?.kind === 'call' ? 'Decline call' : 'Dismiss notification'}
        title={invite?.kind === 'call' ? 'Decline call' : 'Dismiss notification'}
        onClick={(event) => {
          event.stopPropagation()
          closeNotice()
        }}
      >
        ×
      </button>
    </div>,
    document.body,
  )
}

function inviteKindLabel(invite: ChatInvite) {
  switch (invite.kind) {
    case 'rounds':
      return 'ROUNDS invite'
    case 'vm':
      return 'VM invite'
    case 'ptransfer':
      return 'pTransfer file'
    case 'listen':
      return invite.media === 'watch' ? 'Watch party invite' : 'Listen party invite'
    case 'playables':
      return 'Playables invite'
    case 'call':
      return 'Voice call invite'
  }
}

function invitePreview(invite: ChatInvite) {
  switch (invite.kind) {
    case 'rounds':
      return 'Play ROUNDS with them.'
    case 'vm':
      return 'Control a shared virtual machine with them.'
    case 'ptransfer':
      return `Receive ${invite.fileName || 'a file'} on pTransfer.`
    case 'listen':
      return invite.media === 'watch'
        ? `Join their watch party${invite.title ? `: ${invite.title}` : ''}.`
        : `Join their listen party${invite.title ? `: ${invite.title}` : ''}.`
    case 'playables':
      return `Play ${invite.gameName} with them.`
    case 'call':
      return 'Accept to join their voice call.'
  }
}
