import type { CloakTarget } from './cloak'

export type CloakPreset = {
  id: CloakTarget
  name: string
  /** Tab title the disguise shows. */
  title: string
  /** Favicon the disguise shows, served from public/img/cloaks. */
  icon: string
}

function icon(name: string) {
  return `/img/cloaks/${name}.ico`
}

export const CLOAK_PRESETS: CloakPreset[] = [
  { id: 'none', name: 'None', title: 'Plutonium', icon: '/icon-white.png' },
  {
    id: 'drive',
    name: 'Google Drive',
    title: 'My Drive - Google Drive',
    icon: icon('drive'),
  },
  {
    id: 'classroom',
    name: 'Google Classroom',
    title: 'Classes - Google Classroom',
    icon: icon('classroom'),
  },
  {
    id: 'mcgraw',
    name: 'McGraw Hill Education',
    title: 'McGraw Hill Education',
    icon: icon('mcgraw'),
  },
  {
    id: 'gmail',
    name: 'Gmail',
    title: 'Inbox - Gmail',
    icon: icon('gmail'),
  },
  {
    id: 'iready',
    name: 'i-Ready',
    title: 'i-Ready',
    icon: icon('iready'),
  },
]

export function presetFor(id: CloakTarget) {
  return CLOAK_PRESETS.find((preset) => preset.id === id)
}
