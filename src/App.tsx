import { useCallback, useEffect, useRef, useState } from 'react'
import AccountCenter from '@/components/account-center/account-center'
import SystemDock from '@/components/system-dock/system-dock'
import WeatherDock from '@/components/weather-dock/weather-dock'
import AddressBar from '@/components/address-bar/address-bar'
import ChromeTabs from '@/components/chrome-tabs/chrome-tabs'
import ClipButton, { useClipAvailability } from '@/components/clip-button/clip-button'
import ClipToaster from '@/components/clip-button/clip-toaster'
import Clock from '@/components/clock/clock'
import DesktopGate from '@/components/desktop-gate/desktop-gate'
import DistortionWave from '@/components/distortion-wave/distortion-wave'
import type { WaveOrigin, WavePhase } from '@/components/distortion-wave/distortion-wave'
import FeedbackPanel from '@/components/feedback-panel/feedback-panel'
import HandleGate from '@/components/handle-gate/handle-gate'
import LegalPanel from '@/components/legal-panel/legal-panel'
import type { LegalSection } from '@/lib/legal'
import PageFrame from '@/components/page-frame/page-frame'
import PageView from '@/components/page-view/page-view'
import PchatToast from '@/components/pchat-toast/pchat-toast'
import { isSpecialtyGame } from '@/components/specialty-page/specialty-page'
import HomeFooter from '@/components/home-footer/home-footer'
import HomeLyrics from '@/components/home-lyrics/home-lyrics'
import Pins from '@/components/pins/pins'
import QuickApps from '@/components/quick-apps/quick-apps'
import RadioWidget from '@/components/radio-widget/radio-widget'
import SearchBar from '@/components/search-bar/search-bar'
import SocialLinks from '@/components/social-links/social-links'
import TransferOverlay from '@/components/transfer-overlay/transfer-overlay'
import VoiceCall from '@/components/voice-call/voice-call'
import { useCloak } from '@/hooks/use-cloak'
import { useNet } from '@/hooks/use-net'
import { usePerformance } from '@/hooks/use-performance'
import { useSeasonalTheme } from '@/hooks/use-seasonal-theme'
import { useTabs } from '@/hooks/use-tabs'
import { applyCloak } from '@/lib/cloak-disguise'
import { familyFor } from '@/lib/net/engines'
import { ensureConnected } from '@/lib/net/net-store'
import { isWebUrl } from '@/lib/net/url'
import { resolveUrl } from '@/lib/pluto-routes'
import { startPresenceTracker } from '@/lib/presence/tracker'
import '@/lib/radio/sync'
import '@/lib/music/sync'
import { initExtensions, setExtensionHost } from '@/lib/extensions/sapphire'
import './app-shell.css'

export default function App() {
  const { tabs, activeId, addTab, selectTab, closeTab, moveTab, navigate, openPage, back, forward, newTabPage } = useTabs()
  const net = useNet()
  const performance = usePerformance()
  const cloak = useCloak()
  useSeasonalTheme()
  const [dialog, setDialog] = useState<'feedback' | 'legal' | null>(null)
  const [legalSection, setLegalSection] = useState<LegalSection>('terms')
  const [reloadToken, setReloadToken] = useState(0)
  const [searchActive, setSearchActive] = useState(false)
  const [focusSearch, setFocusSearch] = useState(false)
  const [wave, setWave] = useState<{ origin: WaveOrigin; phase: WavePhase } | null>(null)
  const waveJob = useRef<{ input: string; resolve: (accepted: boolean) => void; accepted: boolean } | null>(null)

  const searchWithWave = useCallback(
    (input: string, origin?: DOMRect) =>
      new Promise<boolean>((resolve) => {
        const source: WaveOrigin = origin
          ? { x: origin.left, y: origin.top, width: origin.width, height: origin.height }
          : { x: window.innerWidth / 2 - 260, y: window.innerHeight / 2 - 24, width: 520, height: 48 }
        waveJob.current?.resolve(false)
        waveJob.current = { input, resolve, accepted: false }
        setWave({ origin: source, phase: 'cover' })
      }),
    [],
  )

  const onWaveCovered = useCallback(() => {
    const job = waveJob.current
    if (!job) return
    void navigate(job.input)
      .catch(() => false)
      .then((accepted) => {
        job.accepted = accepted
        setWave((current) => (current ? { ...current, phase: 'reveal' } : current))
      })
  }, [navigate])

  const onWaveFinished = useCallback(() => {
    const job = waveJob.current
    waveJob.current = null
    setWave(null)
    job?.resolve(job.accepted)
  }, [])

  const clearSearchFocus = useCallback(() => setFocusSearch(false), [])

  useEffect(() => {
    function onNavigate(event: Event) {
      const detail = (event as CustomEvent<string>).detail
      if (typeof detail === 'string' && detail) void navigate(detail)
    }
    window.addEventListener('plu:navigate', onNavigate)
    return () => window.removeEventListener('plu:navigate', onNavigate)
  }, [navigate])

  const activeTab = tabs.find((tab) => tab.id === activeId)

  // Extensions see the same tab list the chrome shows, and their tabs.* calls
  // drive these same handlers.
  useEffect(() => {
    setExtensionHost(
      { tabs: tabs.map((tab) => ({ id: tab.id, title: tab.title, url: tab.url })), activeId },
      { navigate: (input) => void navigate(input), addTab, closeTab, selectTab },
    )
  }, [tabs, activeId, navigate, addTab, closeTab, selectTab])

  useEffect(() => {
    initExtensions()
  }, [])

  useEffect(() => startPresenceTracker(), [])
  const page = activeTab ? resolveUrl(activeTab.url) : null
  const onWeb = !!activeTab && isWebUrl(activeTab.url)
  const clipReady = useClipAvailability() === 'ready'
  const family = familyFor(net.engine)
  const home = !onWeb && !page
  // The client, and a specialty game that exists, own the whole viewport. A
  // stale link to a game that has left the list shows the list, so it keeps the
  // top bar.
  const clientPage = page?.id === 'mc' || (page?.id === 'specialty' && isSpecialtyGame(page.hash))

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.repeat || event.shiftKey || event.altKey) return
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return
      if (page?.id === 'ai') return
      event.preventDefault()
      if (!home) addTab()
      setFocusSearch(true)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [home, addTab, page?.id])

  useEffect(() => {
    void ensureConnected()
  }, [net.engine])

  // The Plutonium Client asks for this from inside its frame.
  useEffect(() => {
    function onCloseTab() {
      if (activeTab) closeTab(activeTab.id)
    }
    window.addEventListener('plu:close-tab', onCloseTab)
    return () => window.removeEventListener('plu:close-tab', onCloseTab)
  }, [activeTab, closeTab])

  useEffect(() => {
    applyCloak(cloak)
  }, [cloak.tab, cloak.global, cloak.target])

  useEffect(() => {
    if (!dialog) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setDialog(null)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [dialog])

  useEffect(() => {
    setSearchActive(false)
  }, [activeId, activeTab?.url, home])

  useEffect(() => {
    setReloadToken((token) => token + 1)
  }, [net.engine])

  return (
    <>
      <div className={clientPage ? 'app-shell is-client' : 'app-shell'}>
        <div className="app-shell__bar">
          <button type="button" className="app-shell__logo-btn" onClick={newTabPage} aria-label="New tab" title="New tab">
            <img className="app-shell__logo" src="/plutonium-logo.png" alt="Plutonium" draggable={false} />
          </button>
          <div className="app-shell__zone app-shell__zone--tabs">
            <ChromeTabs
            tabs={tabs}
            activeId={activeId}
            onSelect={selectTab}
            onAdd={addTab}
            onClose={closeTab}
            onReorder={moveTab}
            trailing={
              onWeb && clipReady ? (
                <ClipButton
                  variant="pill"
                  target={() => document.getElementById('page-frame')}
                  label={() => activeTab?.title || 'Proxied page'}
                  source="tab"
                />
              ) : null
            }
            />
          </div>
          {/* Its own bar, between the tabs and the read-outs. */}
          <div className="app-shell__zone app-shell__zone--now">
            <RadioWidget onOpen={(href) => void openPage(href)} />
          </div>
          {/* Right third of the bar, cut into three separate bars. */}
          <div className="app-shell__group">
            <div className="app-shell__zone app-shell__zone--readout">
              <WeatherDock />
            </div>
            <div className="app-shell__zone app-shell__zone--readout">
              <SystemDock />
            </div>
            <div className="app-shell__zone app-shell__zone--readout">
              <Clock />
            </div>
          </div>
          {/* Off the bar, in the same top-right corner but larger. */}
          <AccountCenter showTrigger />
        </div>

        {onWeb && activeTab && (
          <AddressBar
            url={activeTab.url}
            canBack={activeTab.index > 0}
            canForward={activeTab.index < activeTab.entries.length - 1}
            onBack={() => back(activeTab.id)}
            onForward={() => forward(activeTab.id)}
            onReload={() => setReloadToken((token) => token + 1)}
            onNavigate={(value) => {
              void navigate(value)
            }}
          />
        )}

        <div className="app-shell__stage">
          <PageFrame
            tab={activeTab}
            visible={onWeb}
            engine={net.engine}
            region={family ? net.regions[family] : ''}
            customRelay={family === 'wisp' && net.useCustom ? net.customWisp : null}
            reloadToken={reloadToken}
            status={net.status}
            error={net.error}
            latency={net.latency}
            onRetry={() => setReloadToken((token) => token + 1)}
          />
          {page && <PageView page={page} />}
        </div>
      </div>

      {home && (
        <>
          <SearchBar
            onNavigate={searchWithWave}
            onActiveChange={setSearchActive}
            onOpenSettings={() => void navigate('pluto://settings')}
            focusRequest={focusSearch}
            onFocusRequest={clearSearchFocus}
          />
          <Pins minimized={searchActive} onOpen={(href) => void navigate(href)} />
          <HomeLyrics hidden={searchActive} />
          <QuickApps hidden={searchActive} onOpen={(href) => void navigate(href)} />
          <HomeFooter hidden={searchActive} />
          <SocialLinks />
        </>
      )}

      {dialog === 'feedback' && (
        <FeedbackPanel
          onClose={() => setDialog(null)}
          onOpenPrivacy={() => {
            setLegalSection('privacy')
            setDialog('legal')
          }}
        />
      )}
      {dialog === 'legal' && (
        <LegalPanel section={legalSection} onSectionChange={setLegalSection} onClose={() => setDialog(null)} />
      )}

      <DesktopGate />
      <TransferOverlay />
      <ClipToaster />
      <PchatToast hidden={page?.id === 'chat'} />
      <VoiceCall />
      {wave && (
        <DistortionWave
          origin={wave.origin}
          phase={wave.phase}
          onCovered={onWaveCovered}
          onFinished={onWaveFinished}
        />
      )}
      <HandleGate />
    </>
  )
}
