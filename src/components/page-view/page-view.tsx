import AiPage from '@/components/ai-page/ai-page'
import SocialPage, { type SocialSection } from '@/components/social-page/social-page'
import ClipsPage from '@/components/clips-page/clips-page'
import DrivePage from '@/components/drive-page/drive-page'
import PTransferPage from '@/components/ptransfer-page/ptransfer-page'
import GamesPage, { type GameSection } from '@/components/games-page/games-page'
import McPage from '@/components/mc-page/mc-page'
import MediaPage from '@/components/media-page/media-page'
import MusicPage from '@/components/music-page/music-page'
import PartnersPage from '@/components/partners-page/partners-page'
import SoundsPage from '@/components/sounds-page/sounds-page'
import SpecialtyPage from '@/components/specialty-page/specialty-page'
import { isSpecialtyGame } from '@/lib/specialty-games'
import VmsPage from '@/components/vms-page/vms-page'
import SettingsPage from '@/components/settings-page/settings-page'
import type { PlutoRoute } from '@/lib/pluto-routes'
import './page-view.css'

function queryOf(page: PlutoRoute) {
  return page.params.get('q') ?? page.params.get('search') ?? ''
}

function sectionOf(page: PlutoRoute): GameSection | undefined {
  const value = page.params.get('section')
  return value === 'specialty' || value === 'browser' || value === 'cloud' || value === 'playables' ? value : undefined
}

function socialSectionOf(page: PlutoRoute): SocialSection {
  if (page.id === 'members' || page.id === 'friends') return 'members'
  if (page.id === 'phone') return 'calls'
  const value = page.params.get('section') ?? page.params.get('tab')
  return value === 'members' || value === 'calls' || value === 'chats' ? value : 'chats'
}

export default function PageView({ page }: { page: PlutoRoute }) {
  if (page.id === 'games') {
    return (
      <GamesPage
        query={queryOf(page)}
        launchId={page.hash}
        initialSection={sectionOf(page)}
      />
    )
  }

  if (page.id === 'media') {
    const category = (page.params.get('category') ?? '').toLowerCase()
    const initialKind = category === 'a' || category === 'anime' ? 'anime' : category === 't' || category === 'tv' ? 'tv' : 'movie'
    return <MediaPage initialKind={initialKind} initialQuery={queryOf(page)} />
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

  if (page.id === 'settings') {
    return <SettingsPage initialSection={page.params.get('section') ?? page.params.get('q') ?? ''} />
  }

  return (
    <div className="page-view">
      <h1 className="page-view__title">{page.title}</h1>
    </div>
  )
}
