/**
 * Chat invites: every kind travels inside one encrypted pChat message and
 * opens its own tool when the other person accepts it.
 */
import { acceptVmInvite, isVmInviteExpired, normalizeVmInvite, type VmInvite } from './vm-invite'
import {
  acceptRoundsInvite,
  isRoundsInviteExpired,
  normalizeRoundsInvite,
  type RoundsInvite,
} from './rounds-invite'
import {
  acceptTransferInvite,
  isTransferInviteExpired,
  normalizeTransferInvite,
  type TransferInvite,
} from './transfer-invite'
import {
  acceptListenInvite,
  isListenInviteExpired,
  normalizeListenInvite,
  type ListenPartyInvite,
} from './listen-invite'
import {
  acceptPlayablesInvite,
  isPlayablesInviteExpired,
  normalizePlayablesInvite,
  type PlayablesInvite,
} from './playables-invite'
import {
  acceptCallInvite,
  isCallInviteExpired,
  normalizeCallInvite,
  type CallInvite,
} from './call-invite'

export type ChatInvite =
  | VmInvite
  | RoundsInvite
  | TransferInvite
  | ListenPartyInvite
  | PlayablesInvite
  | CallInvite

export function normalizeChatInvite(value: unknown): ChatInvite | null {
  return (
    normalizeVmInvite(value) ??
    normalizeRoundsInvite(value) ??
    normalizeTransferInvite(value) ??
    normalizeListenInvite(value) ??
    normalizePlayablesInvite(value) ??
    normalizeCallInvite(value)
  )
}

export function isChatInviteExpired(invite: ChatInvite) {
  switch (invite.kind) {
    case 'rounds':
      return isRoundsInviteExpired(invite)
    case 'vm':
      return isVmInviteExpired(invite)
    case 'ptransfer':
      return isTransferInviteExpired(invite)
    case 'listen':
      return isListenInviteExpired(invite)
    case 'playables':
      return isPlayablesInviteExpired(invite)
    case 'call':
      return isCallInviteExpired(invite)
  }
}

export function acceptChatInvite(invite: ChatInvite): boolean {
  switch (invite.kind) {
    case 'rounds':
      return acceptRoundsInvite(invite)
    case 'vm':
      return acceptVmInvite(invite)
    case 'ptransfer':
      return acceptTransferInvite(invite)
    case 'listen':
      return acceptListenInvite(invite)
    case 'playables':
      return acceptPlayablesInvite(invite)
    case 'call':
      return acceptCallInvite(invite)
  }
}
