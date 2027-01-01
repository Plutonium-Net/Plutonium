import { currentSession, deletePathDoc, listPathDocs } from '@/lib/cloud-store'
import { deleteClip } from '@/features/lib/clips/db'
import { deleteConversation } from '@/features/lib/chats'
import { deleteDriveFile, deleteDriveFolder, listDriveShares } from './db'

export type UserDataDoc = {
  id: string
  name: string
  detail?: string
  size: number
  createdAt: number
  badge: string
  data: Record<string, unknown>
}

export type UserDataGroup = {
  id: string
  label: string
  description: string
  href?: string
  action?: string
  warning?: string
  items: UserDataDoc[]
  bytes: number
}

export type AllUserData = {
  groups: UserDataGroup[]
  items: number
  bytes: number
}

type GroupDef = {
  id: string
  label: string
  description: string
  /** Collection under users/{uid}. Omitted for top-level drive_shares. */
  collection?: string
  href?: string
  action?: string
  warning?: string
}

const GROUPS: GroupDef[] = [
  {
    id: 'drive_files',
    label: 'Drive files',
    description: 'Encrypted files saved in Drive.',
    collection: 'drive_files',
    href: 'pluto://drive',
    action: 'open drive',
  },
  {
    id: 'drive_folders',
    label: 'Drive folders',
    description: 'Folders in Drive. Deleting a folder also deletes the files inside it.',
    collection: 'drive_folders',
    href: 'pluto://drive',
    action: 'open drive',
  },
  {
    id: 'drive_shares',
    label: 'Drive share links',
    description: 'Read-only share links you made for Drive files.',
    href: 'pluto://drive',
    action: 'open drive',
  },
  {
    id: 'clips',
    label: 'Clips',
    description: 'Encrypted clips saved online.',
    collection: 'clips',
    href: 'pluto://clips',
    action: 'open clips',
  },
  {
    id: 'ai_conversations',
    label: 'AI chats',
    description: 'Saved AI chats and their messages.',
    collection: 'ai_conversations',
    href: 'pluto://ai',
    action: 'open ai',
  },
  {
    id: 'ai_chats',
    label: 'AI character chats',
    description: 'AI chats tied to a character, including older chats.',
    collection: 'ai_chats',
    href: 'pluto://ai',
    action: 'open ai',
  },
  {
    id: 'ai_characters',
    label: 'AI characters',
    description: 'Custom AI characters you made.',
    collection: 'ai_characters',
    href: 'pluto://ai',
    action: 'open ai',
  },
  {
    id: 'ai_conversation_index',
    label: 'AI chat index',
    description: 'The saved order of your AI chats. Deleting it can hide chats until they are saved again.',
    collection: 'ai_conversation_index',
    href: 'pluto://ai',
    action: 'open ai',
  },
  {
    id: 'pchat_identity',
    label: 'Chat identity vault',
    description: 'Encrypted keys for your account chat identity.',
    collection: 'pchat_identity',
    href: 'pluto://social?section=chats',
    action: 'open chat',
    warning: 'Deleting this breaks access to old encrypted chat messages and cannot be undone. New keys are made the next time chat opens.',
  },
  {
    id: 'pchat_files_notice',
    label: 'Chat file notice',
    description: 'Record that you accepted the chat file notice.',
    collection: 'pchat_files_notice',
    href: 'pluto://social?section=chats',
    action: 'open chat',
  },
  {
    id: 'pchat_peers',
    label: 'Verified chat keys',
    description: 'Encryption keys you verified for chat peers.',
    collection: 'pchat_peers',
    href: 'pluto://social?section=chats',
    action: 'open chat',
  },
  {
    id: 'pchat_reads',
    label: 'Chat read marks',
    description: 'Read positions for your chat threads.',
    collection: 'pchat_reads',
    href: 'pluto://social?section=chats',
    action: 'open chat',
  },
  {
    id: 'pchat_threads',
    label: 'Hidden chats',
    description: 'Chat threads removed from your chat list.',
    collection: 'pchat_threads',
    href: 'pluto://social?section=chats',
    action: 'open chat',
  },
  {
    id: 'friends',
    label: 'Friends',
    description: 'Your side of each friendship.',
    collection: 'friends',
    href: 'pluto://social',
    action: 'open social',
    warning: 'Deleting your side can leave the other person on a one-sided link until social refreshes.',
  },
  {
    id: 'friend_requests',
    label: 'Friend requests',
    description: 'Friend requests sent to you.',
    collection: 'friend_requests',
    href: 'pluto://social',
    action: 'open social',
  },
  {
    id: 'friend_requests_sent',
    label: 'Sent friend requests',
    description: 'Friend requests you sent to other people.',
    collection: 'friend_requests_sent',
    href: 'pluto://social',
    action: 'open social',
  },
  {
    id: 'blocks',
    label: 'Blocked accounts',
    description: 'Accounts you blocked in chat and social.',
    collection: 'blocks',
    href: 'pluto://social',
    action: 'open social',
  },
  {
    id: 'social_settings',
    label: 'Social settings',
    description: 'Direct message and social choices.',
    collection: 'social_settings',
    href: 'pluto://social',
    action: 'open social',
  },
  {
    id: 'music_playlists',
    label: 'Music playlists',
    description: 'Playlists saved to your account.',
    collection: 'music_playlists',
    href: 'pluto://music',
    action: 'open music',
  },
  {
    id: 'music_player',
    label: 'Music player state',
    description: 'Saved music queue, volume and position.',
    collection: 'music_player',
    href: 'pluto://music',
    action: 'open music',
  },
  {
    id: 'radio_player',
    label: 'Radio player state',
    description: 'Last radio channel and volume.',
    collection: 'radio_player',
    href: 'pluto://radio',
    action: 'open radio',
  },
  {
    id: 'preferences',
    label: 'Preferences and settings',
    description: 'Dock, pins, AI choices and other app settings for this account.',
    collection: 'preferences',
    href: 'pluto://settings',
    action: 'open settings',
  },
  {
    id: 'tabs',
    label: 'Browser tabs',
    description: 'Browser tabs synced to this account.',
    collection: 'tabs',
  },
  {
    id: 'profile_photo',
    label: 'Profile photo',
    description: 'The cloud copy of your profile photo.',
    collection: 'profile_photo',
    warning: 'Deleting this removes the cloud copy. Your account profile picture can stay on the public account.',
  },
  {
    id: 'extensions',
    label: 'Synced extensions',
    description: 'The list of extensions backed up to this account.',
    collection: 'extensions',
    href: 'pluto://settings',
    action: 'open settings',
  },
  {
    id: 'extension_files',
    label: 'Extension files',
    description: 'Saved extension package parts for cloud sync.',
    collection: 'extension_files',
    href: 'pluto://settings',
    action: 'open settings',
  },
  {
    id: 'pchat_accepts',
    label: 'Legacy chat accepts',
    description: 'Old chat consent records kept for legacy chatspaces.',
    collection: 'pchat_accepts',
    href: 'pluto://social?section=chats',
    action: 'open chat',
  },
]

const GROUP_BY_ID = new Map(GROUPS.map((group) => [group.id, group]))

const text = (value: unknown) => (typeof value === 'string' ? value : '')
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function extOf(name: string) {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return 'FILE'
  return name.slice(dot + 1).toUpperCase().slice(0, 4)
}

function timeOf(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
}

function dateOf(doc: Record<string, unknown>): number {
  return Math.max(
    timeOf(doc.updatedAt),
    timeOf(doc.createdAt),
    timeOf(doc.at),
    timeOf(doc.since),
    timeOf(doc.lastSync),
    timeOf(doc.acceptedAt),
  )
}

function jsonBytes(value: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length
  } catch {
    return 0
  }
}

function docSize(doc: Record<string, unknown>): number {
  const fileSize = num(doc.size)
  return fileSize > 0 ? fileSize : jsonBytes(doc)
}

function messageCount(doc: Record<string, unknown>): number {
  return Array.isArray(doc.messages) ? doc.messages.length : 0
}

function describe(groupId: string, id: string, doc: Record<string, unknown>) {
  let name = id
  let detail = ''
  let badge = 'DATA'

  switch (groupId) {
    case 'drive_files':
      name = text(doc.name) || 'Untitled file'
      detail = text(doc.mime) || 'file'
      badge = extOf(name)
      break
    case 'drive_folders':
      name = text(doc.name) || 'Untitled folder'
      detail = 'folder'
      badge = 'DIR'
      break
    case 'drive_shares':
      name = text(doc.name) || 'Shared file'
      detail = text(doc.mime) || 'share link'
      badge = 'LINK'
      break
    case 'clips':
      name = text(doc.title) || 'Untitled clip'
      detail = text(doc.mime) || 'video'
      badge = 'CLIP'
      break
    case 'ai_conversations':
      name = text(doc.title) || 'AI chat'
      detail = `${messageCount(doc)} message${messageCount(doc) === 1 ? '' : 's'}`
      badge = 'AI'
      break
    case 'ai_chats':
      name = text(doc.title) || 'AI chat'
      detail = `${messageCount(doc)} message${messageCount(doc) === 1 ? '' : 's'}`
      badge = 'AI'
      break
    case 'ai_characters':
      name = 'AI characters'
      detail = `${Array.isArray(doc.items) ? doc.items.length : 0} custom character${Array.isArray(doc.items) && doc.items.length === 1 ? '' : 's'}`
      badge = 'AI'
      break
    case 'ai_conversation_index':
      name = 'AI chat index'
      detail = `${Array.isArray(doc.items) ? doc.items.length : 0} entr${Array.isArray(doc.items) && doc.items.length === 1 ? 'y' : 'ies'}`
      badge = 'AI'
      break
    case 'pchat_identity':
      name = 'Chat identity vault'
      detail = 'encrypted chat keys'
      badge = 'KEYS'
      break
    case 'pchat_files_notice':
      name = 'Chat file notice'
      detail = timeOf(doc.acceptedAt) ? 'accepted' : 'record'
      badge = 'CHAT'
      break
    case 'pchat_peers':
      name = 'Verified chat keys'
      detail = `peer ${id}`
      badge = 'KEYS'
      break
    case 'pchat_reads':
      name = 'Chat read mark'
      detail = `chat ${id}`
      badge = 'READ'
      break
    case 'pchat_threads':
      name = 'Hidden chat'
      detail = `chat ${id}`
      badge = 'HIDE'
      break
    case 'friends':
      name = 'Friend'
      detail = id
      badge = 'FRND'
      break
    case 'friend_requests': {
      const handle = text(doc.handle)
      name = text(doc.name) || (handle ? `@${handle}` : 'Friend request')
      detail = handle ? `@${handle}` : id
      badge = 'REQ'
      break
    }
    case 'friend_requests_sent': {
      const handle = text(doc.handle)
      name = handle ? `Sent to @${handle}` : 'Sent friend request'
      detail = id
      badge = 'REQ'
      break
    }
    case 'blocks':
      name = 'Blocked account'
      detail = id
      badge = 'BLK'
      break
    case 'social_settings':
      name = 'Social settings'
      detail = doc.dmsOff === true ? 'direct messages off' : 'direct messages on'
      badge = 'SOC'
      break
    case 'music_playlists': {
      const count = Array.isArray(doc.playlists) ? doc.playlists.length : 0
      name = 'Music playlists'
      detail = `${count} playlist${count === 1 ? '' : 's'}`
      badge = 'MUS'
      break
    }
    case 'music_player': {
      const count = Array.isArray(doc.queue) ? doc.queue.length : 0
      name = 'Music player state'
      detail = `${count} track${count === 1 ? '' : 's'} in queue`
      badge = 'MUS'
      break
    }
    case 'radio_player': {
      const channel = isRecord(doc.channel) ? doc.channel : null
      name = (channel && text(channel.name)) || 'Radio player state'
      detail = 'last radio channel'
      badge = 'RAD'
      break
    }
    case 'preferences':
      name = 'Preferences and settings'
      detail = `${Object.keys(doc).filter((key) => key !== 'id').length} saved keys`
      badge = 'PREF'
      break
    case 'tabs': {
      const count = Array.isArray(doc.list) ? doc.list.length : 0
      name = 'Browser tabs'
      detail = `${count} tab${count === 1 ? '' : 's'}`
      badge = 'TABS'
      break
    }
    case 'profile_photo':
      name = 'Profile photo'
      detail = text(doc.dataUrl) ? 'saved image' : 'empty'
      badge = 'IMG'
      break
    case 'extensions': {
      const count = Array.isArray(doc.list) ? doc.list.length : 0
      name = 'Synced extensions'
      detail = `${count} extension${count === 1 ? '' : 's'}`
      badge = 'EXT'
      break
    }
    case 'extension_files':
      name = id
      detail = 'extension file chunk'
      badge = 'FILE'
      break
    case 'pchat_accepts':
      name = 'Legacy chat consent'
      detail = id
      badge = 'CHAT'
      break
    default:
      detail = groupId
  }

  return { name, detail, badge }
}

async function loadGroup(uid: string, def: GroupDef): Promise<UserDataGroup> {
  let docs: Record<string, unknown>[]

  if (def.id === 'drive_shares') {
    const shares = await listDriveShares().catch(() => [])
    docs = shares.map((share) => ({ ...share, id: share.token }))
  } else if (def.collection) {
    docs = await listPathDocs(`users/${uid}/${def.collection}`).catch(() => [])
  } else {
    docs = []
  }

  const items = docs
    .map((doc): UserDataDoc | null => {
      const id = text(doc.id)
      if (!id) return null
      const info = describe(def.id, id, doc)
      return {
        id,
        name: info.name,
        detail: info.detail || undefined,
        size: docSize(doc),
        createdAt: dateOf(doc),
        badge: info.badge,
        data: doc,
      }
    })
    .filter((item): item is UserDataDoc => item !== null)
    .sort((a, b) => b.createdAt - a.createdAt)

  return {
    id: def.id,
    label: def.label,
    description: def.description,
    href: def.href,
    action: def.action,
    warning: def.warning,
    items,
    bytes: items.reduce((sum, item) => sum + item.size, 0),
  }
}

export async function loadAllUserData(): Promise<AllUserData> {
  const user = currentSession()
  if (!user) throw new Error('Sign in to manage account data.')
  const groups = await Promise.all(GROUPS.map((def) => loadGroup(user.uid, def)))
  return {
    groups,
    items: groups.reduce((sum, group) => sum + group.items.length, 0),
    bytes: groups.reduce((sum, group) => sum + group.bytes, 0),
  }
}

export async function deleteAllUserDataDoc(groupId: string, docId: string): Promise<void> {
  const user = currentSession()
  if (!user) throw new Error('Sign in to manage account data.')

  switch (groupId) {
    case 'drive_files':
      await deleteDriveFile(docId)
      return
    case 'drive_folders':
      await deleteDriveFolder(docId)
      return
    case 'drive_shares':
      await deletePathDoc(`drive_shares/${encodeURIComponent(docId)}`)
      return
    case 'clips':
      await deleteClip(docId)
      return
    case 'ai_conversations':
      await deleteConversation(docId)
      return
    default: {
      const def = GROUP_BY_ID.get(groupId)
      if (!def?.collection) throw new Error('That data group is unknown.')
      await deletePathDoc(`users/${user.uid}/${def.collection}/${encodeURIComponent(docId)}`)
    }
  }
}

export async function deleteAllUserDataGroup(groupId: string): Promise<void> {
  const data = await loadAllUserData()
  const group = data.groups.find((entry) => entry.id === groupId)
  if (!group) return
  for (const item of group.items) {
    await deleteAllUserDataDoc(groupId, item.id)
  }
}

/** Readable JSON for the view window, with very long values cut down. */
export function dataPreview(data: Record<string, unknown>): string {
  let json = ''
  try {
    json = JSON.stringify(
      data,
      (_key, value: unknown) => {
        if (typeof value === 'string' && value.length > 4000) {
          return `${value.slice(0, 4000)}… [${value.length} characters]`
        }
        if (Array.isArray(value) && value.length > 80) {
          return [...value.slice(0, 80), `… ${value.length - 80} more`]
        }
        return value
      },
      2,
    )
  } catch {
    json = 'Could not show this item.'
  }
  return json.length > 60000 ? `${json.slice(0, 60000)}\n… [cut]` : json
}
