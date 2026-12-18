import AiPage from '@/components/ai-page/ai-page'
import ChatPage from '@/components/chat-page/chat-page'
import FriendsPage from '@/components/friends-page/friends-page'
import PhonePage from '@/components/phone-page/phone-page'
import ClipsPage from '@/components/clips-page/clips-page'
import CloudGamingPage from '@/components/cloud-gaming-page/cloud-gaming-page'
import PTransferPage from '@/components/ptransfer-page/ptransfer-page'
import RadioPage from '@/components/radio-page/radio-page'
import GamesPage from '@/components/games-page/games-page'
import McPage from '@/components/mc-page/mc-page'
import MediaPage from '@/components/media-page/media-page'
import MusicPage from '@/components/music-page/music-page'
import PartnersPage from '@/components/partners-page/partners-page'
import PlayablesPage from '@/components/playables-page/playables-page'
import SoundsPage from '@/components/sounds-page/sounds-page'
import SpecialtyPage from '@/components/specialty-page/specialty-page'
import VmsPage from '@/components/vms-page/vms-page'
import SettingsPage from '@/components/settings-page/settings-page'
import type { PlutoRoute } from '@/lib/pluto-routes'
import './page-view.css'

export default function PageView({ page }: { page: PlutoRoute }) {
  if (page.id === 'games') {
    return <GamesPage query={page.params.get('q') ?? ''} launchId={page.hash} />
  }

  if (page.id === 'media') {
    return <MediaPage />
  }

  if (page.id === 'cloud-gaming') {
    return <CloudGamingPage />
  }

  if (page.id === 'vms') {
    return <VmsPage autostart={page.params.get('autostart') === '1'} />
  }

  if (page.id === 'playables') {
    return <PlayablesPage query={page.params.get('q') ?? ''} />
  }

  if (page.id === 'ai') {
    return <AiPage />
  }

  if (page.id === 'ptransfer') {
    return <PTransferPage />
  }

  if (page.id === 'clips') {
    return <ClipsPage />
  }

  if (page.id === 'specialty') {
    return <SpecialtyPage launchId={page.hash} />
  }

  if (page.id === 'mc') {
    return <McPage url={page.params.get('url') ?? ''} />
  }

  if (page.id === 'radio') {
    return <RadioPage />
  }

  if (page.id === 'music') {
    return <MusicPage />
  }

  if (page.id === 'sounds') {
    return <SoundsPage />
  }

  if (page.id === 'chat') {
    return <ChatPage conversationId={page.params.get('conv') ?? ''} />
  }

  if (page.id === 'friends' || page.id === 'members') {
    return <FriendsPage />
  }

  if (page.id === 'phone') {
    return <PhonePage />
  }

  if (page.id === 'partners') {
    return <PartnersPage />
  }

  if (page.id === 'settings') {
    return <SettingsPage />
  }

  return (
    <div className="page-view">
      <h1 className="page-view__title">{page.title}</h1>
    </div>
  )
}
