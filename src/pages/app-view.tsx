import { lazy, Suspense } from 'react'
import type { SocialSection } from '@/features/components/social-page/social-page'
import type { GameSection } from '@/features/components/games-page/games-page'
import { isSpecialtyGame } from '@/features/lib/specialty-games'
import type { PlutoRoute } from '@/lib/pluto-routes'

/* Every feature page is split into its own chunk, so the shell and the home hub
   load first and a feature downloads the first time a tab opens it. */
const AiPage = lazy(() => import('@/features/components/ai-page/ai-page'))
const SocialPage = lazy(() => import('@/features/components/social-page/social-page'))
const ClipsPage = lazy(() => import('@/features/components/clips-page/clips-page'))
const DrivePage = lazy(() => import('@/features/components/drive-page/drive-page'))
const PTransferPage = lazy(() => import('@/features/components/ptransfer-page/ptransfer-page'))
const GamesPage = lazy(() => import('@/features/components/games-page/games-page'))
const McPage = lazy(() => import('@/features/components/mc-page/mc-page'))
const MediaPage = lazy(() => import('@/features/components/media-page/media-page'))
const LiteraturePage = lazy(() => import('@/features/components/literature-page/literature-page'))
const MusicPage = lazy(() => import('@/features/components/music-page/music-page'))
const PartnersPage = lazy(() => import('@/features/components/partners-page/partners-page'))
const SoundsPage = lazy(() => import('@/features/components/sounds-page/sounds-page'))
const ScreensPage = lazy(() => import('@/features/components/screens-page/screens-page'))
const SpecialtyPage = lazy(() => import('@/features/components/specialty-page/specialty-page'))
const VmsPage = lazy(() => import('@/features/components/vms-page/vms-page'))

/* Routes that are backed by the ported Plutonium feature pages. Settings stays
   on the v4 page; everything else mounts the full feature inside the shell. */

const FEATURE_IDS = new Set([
  'games',
  'media',
  'literature',
  'cloud-gaming',
  'vms',
  'playables',
  'ai',
  'ptransfer',
  'clips',
  'drive',
  'specialty',
  'mc',
  'radio',
  'music',
  'sounds',
  'screens',
  'chat',
  'friends',
  'members',
  'phone',
  'social',
  'partners',
])

export function hasAppPage(id: string) {
  return FEATURE_IDS.has(id)
}

function queryOf(page: PlutoRoute) {
  return page.params.get('q') ?? page.params.get('search') ?? ''
}

function sectionOf(page: PlutoRoute): GameSection | undefined {
  const value = page.params.get('section')
  return value === 'specialty' || value === 'browser' || value === 'cloud' || value === 'playables' || value === 'multiplayer'
    ? value
    : undefined
}

function socialSectionOf(page: PlutoRoute): SocialSection {
  if (page.id === 'members' || page.id === 'friends') return 'members'
  if (page.id === 'phone') return 'calls'
  const value = page.params.get('section') ?? page.params.get('tab')
  return value === 'members' || value === 'calls' || value === 'chats' ? value : 'chats'
}

function AppViewInner({ page }: { page: PlutoRoute }) {
  if (page.id === 'games') {
    return <GamesPage query={queryOf(page)} launchId={page.hash} initialSection={sectionOf(page)} />
  }

  if (page.id === 'media') {
    const category = (page.params.get('category') ?? '').toLowerCase()
    const initialKind = category === 'a' || category === 'anime' ? 'anime' : category === 't' || category === 'tv' ? 'tv' : 'movie'
    return <MediaPage initialKind={initialKind} initialQuery={queryOf(page)} />
  }

  if (page.id === 'literature') {
    return <LiteraturePage initialQuery={queryOf(page)} />
  }

  if (page.id === 'cloud-gaming') {
    return <GamesPage query={queryOf(page)} initialSection="cloud" />
  }

  if (page.id === 'vms') {
    return <VmsPage autostart={page.params.get('autostart') === '1'} />
  }

  if (page.id === 'playables') {
    return <GamesPage query={queryOf(page)} launchId={page.hash} initialSection="playables" />
  }

  if (page.id === 'ai') {
    return <AiPage initialQuery={queryOf(page)} />
  }

  if (page.id === 'ptransfer') {
    return <PTransferPage />
  }

  if (page.id === 'clips') {
    return <ClipsPage initialQuery={queryOf(page)} />
  }

  if (page.id === 'drive') {
    return (
      <DrivePage
        initialQuery={queryOf(page)}
        shareToken={page.params.get('share') ?? ''}
        shareHash={page.hash}
      />
    )
  }

  if (page.id === 'specialty') {
    if (isSpecialtyGame(page.hash)) return <SpecialtyPage launchId={page.hash} />
    return <GamesPage query={queryOf(page)} initialSection="specialty" />
  }

  if (page.id === 'mc') {
    return <McPage url={page.params.get('url') ?? ''} />
  }

  if (page.id === 'radio') {
    return <MusicPage initialQuery={queryOf(page)} initialView="radio" />
  }

  if (page.id === 'music') {
    return (
      <MusicPage
        initialQuery={queryOf(page)}
        initialView={page.params.get('view') === 'radio' ? 'radio' : undefined}
      />
    )
  }

  if (page.id === 'sounds') {
    return <SoundsPage initialQuery={queryOf(page)} />
  }

  if (page.id === 'screens') {
    return <ScreensPage />
  }

  if (page.id === 'chat' || page.id === 'friends' || page.id === 'members' || page.id === 'phone' || page.id === 'social') {
    return (
      <SocialPage
        section={socialSectionOf(page)}
        conversationId={page.params.get('conv') ?? ''}
      />
    )
  }

  if (page.id === 'partners') {
    return <PartnersPage />
  }

  return null
}

export default function AppView({ page }: { page: PlutoRoute }) {
  return (
    <Suspense
      fallback={
        <div className="app-loading">
          <span className="spinner" />
        </div>
      }
    >
      <AppViewInner page={page} />
    </Suspense>
  )
}
