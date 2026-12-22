import type { PresenceActivity } from './types'

export function presenceLabel(activity: PresenceActivity | null | undefined): string {
  if (!activity) return ''

  switch (activity.kind) {
    case 'html-game':
    case 'specialty-game':
    case 'playable':
      return `Playing ${activity.title}`
    case 'cloud-game':
      return `Playing ${activity.title} · cloud`
    case 'vm':
      if (activity.role === 'guest') {
        return activity.hostHandle ? `In @${activity.hostHandle}'s virtual machine` : 'In a shared virtual machine'
      }
      return 'In a virtual machine'
    case 'radio': {
      const track = [activity.artist, activity.song].filter(Boolean).join(' – ')
      return track ? `Listening to ${activity.title} · ${track}` : `Listening to ${activity.title}`
    }
    case 'music':
      return activity.artist ? `Listening to ${activity.title} · ${activity.artist}` : `Listening to ${activity.title}`
    case 'media': {
      const episode =
        activity.season && activity.episode
          ? ` · S${activity.season} E${activity.episode}`
          : activity.season
            ? ` · S${activity.season}`
            : activity.episode
              ? ` · E${activity.episode}`
              : ''
      return `Watching ${activity.title}${episode}`
    }
  }
}
