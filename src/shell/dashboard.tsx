import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import Icon from '@/ui/icon'
import Flower from './flower'
import Join from './join'
import RubberSegment from './RubberSegment'
import { useWeather, weatherIcon } from './weather'
import { useAccount } from '@/hooks/use-account'
import { useProfilePhoto } from '@/hooks/use-profile-photo'
import { useNet } from '@/hooks/use-net'
import { engineLabel, familyFor } from '@/lib/net/engines'
import { useNow, useSystemStats } from '@/lib/system'
import { artUrl, trackKey } from '@/legacy/lib/music/api'
import { fetchLyrics, type Lyrics } from '@/legacy/lib/music/lyrics'
import { useMusicPlayer } from '@/legacy/hooks/use-music-player'
import { useRadioPlayer } from '@/legacy/hooks/use-radio-player'
import KaraokeLyrics from '@/legacy/components/music-page/karaoke-lyrics'
import { nextTrack, prevTrack, seek, togglePlay, trackOf } from '@/legacy/lib/music/player'
import { pauseRadio, playChannel } from '@/legacy/lib/radio/player'
import '@/legacy/components/music-page/music-page.css'

export type DashTab = 'dashboard' | 'media' | 'performance' | 'weather'

const TABS: { id: DashTab; label: string; icon: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { id: 'media', label: 'Media', icon: 'library_music' },
  { id: 'performance', label: 'Performance', icon: 'monitor_heart' },
  { id: 'weather', label: 'Weather', icon: 'partly_cloudy_day' },
]

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const BOOT_TIME = Date.now()

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return ''
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function calendarCells(year: number, month: number) {
  const first = new Date(year, month, 1)
  const start = new Date(year, month, 1 - first.getDay())
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)
    return { date, out: date.getMonth() !== month }
  })
}

function MediaCard({
  detailed = false,
  onNavigate,
}: {
  detailed?: boolean
  onNavigate: (href: string) => void
}) {
  const music = useMusicPlayer()
  const radio = useRadioPlayer()
  const track = trackOf(music)
  const musicLive = !!track && (music.state === 'playing' || music.state === 'paused' || music.state === 'loading')
  const radioLive = !musicLive && radio.state === 'playing' && !!radio.channel
  const playing = music.state === 'playing' || radio.state === 'playing'
  const title = musicLive && track ? track.title : radioLive ? radio.track?.title || radio.channel?.name || 'Live radio' : 'Nothing playing'
  const sub = musicLive && track ? track.artist : radioLive ? radio.track?.artist || 'Live radio' : 'Try playing some music!'
  const art = musicLive && track ? artUrl(track.artwork) ?? '' : ''

  function onPlay() {
    if (musicLive) {
      togglePlay()
      return
    }
    if (radioLive) {
      pauseRadio()
      return
    }
    onNavigate('pluto://music')
  }

  return (
    <div className={`dcard dcard--media${detailed ? ' is-detailed' : ''}${art ? ' has-art' : ''}`}>
      {art && (
        <img
          className="dcard-media-bg"
          src={art}
          alt=""
          aria-hidden="true"
          draggable={false}
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'center',
            pointerEvents: 'none',
          }}
        />
      )}
      <div className="media-art">
        {art ? <img src={art} alt="" /> : <Icon name="music_note" />}
      </div>
      <div className="media-title">{title}</div>
      <div className="media-sub">{sub}</div>
      {!musicLive && !radioLive && <div className="media-sub">Music, radio and lyrics show up here</div>}
      <div className="media-controls">
        <button type="button" onClick={() => prevTrack()} aria-label="Previous track" disabled={!musicLive}>
          <Icon name="skip_previous" />
        </button>
        <button type="button" className="media-play" onClick={onPlay} aria-label={playing ? 'Pause' : 'Play'}>
          <Icon name={playing ? 'pause' : 'play_arrow'} />
        </button>
        <button type="button" onClick={() => nextTrack()} aria-label="Next track" disabled={!musicLive}>
          <Icon name="skip_next" />
        </button>
      </div>
      <button type="button" className="media-mascot" onClick={() => onNavigate('pluto://music')} title="Open Music" aria-label="Open Music">
        <Icon name="pets" fill />
      </button>
    </div>
  )
}

function clockTime(seconds: number | null | undefined) {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '0:00'
  const total = Math.floor(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

function MediaTab() {
  const music = useMusicPlayer()
  const radio = useRadioPlayer()
  const track = trackOf(music)
  const musicLive = !!track && music.state !== 'idle'
  const radioLive =
    !musicLive && !!radio.channel && (radio.state === 'playing' || radio.state === 'paused' || radio.state === 'loading')

  const [lyrics, setLyrics] = useState<Lyrics | null>(null)
  const [lyricsState, setLyricsState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const lyricsKey = musicLive && track ? trackKey(track) : null

  useEffect(() => {
    if (!track || !musicLive) {
      setLyrics(null)
      setLyricsState('idle')
      return undefined
    }
    const controller = new AbortController()
    setLyrics(null)
    setLyricsState('loading')
    fetchLyrics(track, controller.signal)
      .then((found) => {
        if (controller.signal.aborted) return
        setLyrics(found)
        setLyricsState(found ? 'ready' : 'error')
      })
      .catch(() => {
        if (!controller.signal.aborted) setLyricsState('error')
      })
    return () => controller.abort()
  }, [lyricsKey, musicLive])

  if (!musicLive && !radioLive) {
    return (
      <div className="media-empty">
        <span className="media-empty__icon">
          <Icon name="music_note" />
        </span>
        <h3 className="media-empty__title">Nothing Playing</h3>
        <p className="media-empty__sub">Play music or radio to see it here.</p>
      </div>
    )
  }

  if (radioLive && radio.channel) {
    const playing = radio.state === 'playing' || radio.state === 'loading'
    const channel = radio.channel
    return (
      <section className="dcard media-now is-radio">
        <div className="media-now__left">
          <div className="media-now__art">
            {channel.image ? <img src={channel.image} alt="" /> : <Icon name="radio" />}
          </div>
          <div className="media-now__info">
            <div className="media-now__kicker">Live radio · {channel.name}</div>
            <div className="media-now__title">{radio.track?.title || channel.name}</div>
            <div className="media-now__sub">{radio.track?.artist || channel.providerLabel || 'Live radio'}</div>
            <div className="media-controls">
              <button type="button" onClick={pauseRadio} aria-label="Stop radio">
                <Icon name="stop" />
              </button>
              <button
                type="button"
                className="media-play"
                onClick={() => {
                  if (radio.state === 'playing' || radio.state === 'loading') pauseRadio()
                  else playChannel(channel, radio.base)
                }}
                aria-label={playing ? 'Pause' : 'Play'}
              >
                <Icon name={playing ? 'pause' : 'play_arrow'} />
              </button>
            </div>
          </div>
        </div>
      </section>
    )
  }

  if (!track) return null

  const playing = music.state === 'playing' || music.state === 'loading'
  const art = artUrl(track.artwork)
  const progress = music.duration > 0 ? `${Math.min(100, (music.position / music.duration) * 100)}%` : '0%'
  const max = Math.max(1, Math.floor(music.duration))

  return (
    <section className="dcard media-now is-music">
      <div className="media-now__left">
        <div className="media-now__art">
          {art ? <img src={art} alt="" /> : <Icon name="music_note" />}
        </div>
        <div className="media-now__info">
          <div className="media-now__kicker">Now playing</div>
          <div className="media-now__title">{track.title}</div>
          <div className="media-now__sub">{track.artist || 'Unknown artist'}</div>
          <div className="media-now__scrub">
            <span>{clockTime(music.position)}</span>
            <input
              type="range"
              min={0}
              max={max}
              step={1}
              value={Math.min(Math.floor(music.position), Math.max(0, Math.floor(music.duration)))}
              onChange={(event) => seek(Number(event.target.value))}
              style={{ '--fill': progress } as CSSProperties}
              aria-label="Seek"
            />
            <span>{clockTime(music.duration)}</span>
          </div>
          <div className="media-controls">
            <button type="button" onClick={() => prevTrack()} aria-label="Previous track">
              <Icon name="skip_previous" />
            </button>
            <button type="button" className="media-play" onClick={() => togglePlay()} aria-label={playing ? 'Pause' : 'Play'}>
              <Icon name={playing ? 'pause' : 'play_arrow'} />
            </button>
            <button type="button" onClick={() => nextTrack()} aria-label="Next track">
              <Icon name="skip_next" />
            </button>
          </div>
        </div>
      </div>
      <div className="media-now__lyrics">
        {lyricsState === 'loading' && <p className="media-now__lyrics-note">Fetching lyrics…</p>}
        {lyricsState === 'error' && <p className="media-now__lyrics-note">No lyrics found for this track.</p>}
        {lyricsState === 'ready' && lyrics && lyrics.synced.length > 0 && (
          <KaraokeLyrics
            lines={lyrics.synced}
            position={music.position}
            playing={music.state === 'playing'}
            onSeek={seek}
          />
        )}
        {lyricsState === 'ready' && lyrics && lyrics.synced.length === 0 && lyrics.plain && (
          <p className="media-now__lyrics-plain">{lyrics.plain}</p>
        )}
      </div>
    </section>
  )
}

export default function Dashboard({
  tab,
  closing = false,
  onTab,
  onClose,
  onOpenSettings,
  onNavigate,
}: {
  tab: DashTab
  closing?: boolean
  onTab: (tab: DashTab) => void
  onClose: () => void
  onOpenSettings: (section?: string) => void
  onNavigate: (href: string) => void
}) {
  /* Remember which way the tab moved, so the new panel slides in from that side. */
  const tabIndex = TABS.findIndex((item) => item.id === tab)
  const lastIndex = useRef(tabIndex)
  const slideDir = useRef<'left' | 'right'>('left')
  if (tabIndex !== lastIndex.current) {
    slideDir.current = tabIndex > lastIndex.current ? 'left' : 'right'
    lastIndex.current = tabIndex
  }

  const now = useNow(1000)
  const weather = useWeather()
  const stats = useSystemStats()
  const net = useNet()
  const { user } = useAccount()
  const { photo: profilePhoto } = useProfilePhoto(user)
  const family = familyFor(net.engine)
  const region = family ? net.regions[family] : 'remote'

  const [monthOffset, setMonthOffset] = useState(0)
  const shownMonth = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1)
  const cells = useMemo(
    () => calendarCells(shownMonth.getFullYear(), shownMonth.getMonth()),
    [shownMonth.getFullYear(), shownMonth.getMonth()],
  )
  const monthLabel = shownMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

  const hours = now.getHours()
  const hh = String(hours % 12 || 12).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  const ampm = hours >= 12 ? 'PM' : 'AM'
  const dateMini = `${now.toLocaleDateString('en-US', { weekday: 'short' })} • ${String(now.getDate()).padStart(2, '0')} ${now
    .toLocaleDateString('en-US', { month: 'short' })
    .toUpperCase()}`.toUpperCase()
  const uptimeMin = Math.max(0, Math.floor((now.getTime() - BOOT_TIME) / 60000))
  const displayName = user?.displayName || user?.email || 'Guest'

  const isToday = (date: Date) =>
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()

  const gauges = [
    {
      icon: 'developer_board',
      v: stats.cores ? Math.min(100, stats.cores * 6) : 0,
      label: 'CPU',
      value: stats.cores ? `${stats.cores} threads` : 'not reported',
      title: stats.cores ? `${stats.cores} CPU threads` : 'CPU threads not reported',
    },
    {
      icon: 'memory',
      v: stats.memPct ?? 0,
      label: 'Memory',
      value: stats.memPct !== null ? `${stats.memPct}% of heap` : 'not reported',
      title: stats.memPct !== null ? `Memory ${stats.memPct}%` : 'Memory not reported',
    },
    {
      icon: 'battery_full',
      v: stats.batteryPct ?? 0,
      colour: 'var(--tertiary)',
      label: 'Battery',
      value: stats.batteryPct !== null ? `${stats.batteryPct}%` : 'not reported',
      title: stats.batteryPct !== null ? `Battery ${stats.batteryPct}%` : 'Battery not reported',
    },
  ]

  return (
    <>
      <button type="button" className="popup-scrim" aria-label="Close dashboard" onClick={onClose} />
      <section className={`dashboard${closing ? ' is-closing' : ''}`} role="dialog" aria-label="Dashboard">
        <Join corner="br" className="join--shoulder-l" />
        <Join corner="bl" className="join--shoulder-r" />
        <div className="dash-tabs">
          <RubberSegment
            items={TABS.map((item) => ({ value: item.id, label: item.label, icon: <Icon name={item.icon} /> }))}
            value={tab}
            onChange={(value) => onTab(value as DashTab)}
            trackColor="color-mix(in srgb, var(--on-surface) 7%, transparent)"
            thumbColor="var(--primary)"
            textColor="var(--on-surface-variant)"
            activeTextColor="var(--on-primary)"
            size="md"
            radius={16}
            inset={4}
            equalSlots
            stretch={100}
            squash={3}
            speed={1}
            glide={75}
            draggable
            aria-label="Dashboard section"
          />
        </div>

        <div className={`dash-body slide-${slideDir.current}`} key={tab}>
          {tab === 'dashboard' && (
            <div className="dash-grid">
              <button type="button" className="dcard dcard--location" onClick={() => onTab('weather')}>
                <span className="dcard__bigicon">
                  <Icon name="location_on" />
                </span>
                <span style={{ minWidth: 0 }}>
                  <span className="dcard__value" style={{ display: 'block' }}>
                    {weather?.city ?? '--'}
                  </span>
                  <span className="dcard__kicker" style={{ display: 'block' }}>
                    {weather ? `${weather.tempF}°F · ${weather.desc}` : 'Set your location'}
                  </span>
                </span>
              </button>

              <div className="dcard dcard--profile">
                <span className="profile-big-avatar">
                  {profilePhoto ? <img src={profilePhoto} alt="" /> : initialsOf(displayName) ? <strong>{initialsOf(displayName)}</strong> : <Flower size={26} />}
                  <span className="profile-big-avatar__badge">
                    <Icon name="person_add" />
                  </span>
                </span>
                <div className="profile-card__info">
                  <span className="profile-chip">
                    <Icon name="person" />
                    {displayName}
                  </span>
                  <span className="profile-up">
                    <Icon name="verified_user" fill />
                    {user ? `synced · up ${uptimeMin}m` : `Guest · up ${uptimeMin}m`}
                  </span>
                </div>
              </div>

              <MediaCard onNavigate={onNavigate} />

              <div className="dcard dcard--clock">
                <div className="clock-hm" role="timer" aria-label={`${hh}:${mm} ${ampm}`}>
                  <span className="clock-h">{hh}</span>
                  <span className="clock-side">
                    <span className="clock-m">{mm}</span>
                    <span className="clock-ampm">{ampm}</span>
                  </span>
                </div>
                <span className="clock-date">{dateMini}</span>
              </div>

              <div className="dcard dcard--calendar">
                <div className="cal-head">
                  <button type="button" className="cal-nav" onClick={() => setMonthOffset((value) => value - 1)} aria-label="Previous month">
                    <Icon name="chevron_left" />
                  </button>
                  <span className="cal-title">{monthLabel}</span>
                  <button type="button" className="cal-nav" onClick={() => setMonthOffset((value) => value + 1)} aria-label="Next month">
                    <Icon name="chevron_right" />
                  </button>
                </div>
                <div className="cal-grid">
                  {DOW.map((day) => (
                    <span key={day} className="cal-dow">
                      {day}
                    </span>
                  ))}
                  {cells.map((cell) => (
                    <span
                      key={cell.date.toISOString()}
                      className={`cal-day${cell.out ? ' is-out' : ''}${isToday(cell.date) ? ' is-today' : ''}`}
                    >
                      {cell.date.getDate()}
                    </span>
                  ))}
                </div>
              </div>

              <div className="dcard dcard--gauges">
                {gauges.map((gauge) => (
                  <div key={gauge.icon} className="gauge-item" title={gauge.title}>
                    <div
                      className="gauge"
                      style={{
                        ['--v' as string]: gauge.v,
                        ...(gauge.colour ? { ['--gauge-colour' as string]: gauge.colour } : {}),
                      }}
                    >
                      <Icon name={gauge.icon} />
                    </div>
                    <span className="gauge__label">{gauge.label}</span>
                    <span className="gauge__value">{gauge.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'media' && (
            <div className="media-tab">
              <MediaTab />
            </div>
          )}

          {tab === 'performance' && (
            <div>
              <div className="panel-grid">
                <div className="dcard perf-card">
                  <div className="perf-card__head">
                    <span className="perf-card__label">
                      <Icon name="memory" />
                      Memory
                    </span>
                    <span className="chip chip--primary">{stats.memPct !== null ? `${stats.memPct}%` : 'n/a'}</span>
                  </div>
                  <div className="perf-card__value">
                    {stats.memUsedMb !== null ? `${stats.memUsedMb} MB` : 'Not reported'}
                  </div>
                  <div className="perf-card__sub">
                    {stats.memLimitMb !== null ? `of ${stats.memLimitMb} MB heap for this tab` : 'This browser does not expose heap use.'}
                  </div>
                </div>

                <div className="dcard perf-card">
                  <div className="perf-card__head">
                    <span className="perf-card__label">
                      <Icon name="developer_board" />
                      CPU
                    </span>
                  </div>
                  <div className="perf-card__value">{stats.cores ? `${stats.cores} threads` : 'Not reported'}</div>
                  <div className="perf-card__sub">Logical cores exposed by this device.</div>
                </div>

                <div className="dcard perf-card">
                  <div className="perf-card__head">
                    <span className="perf-card__label">
                      <Icon name="battery_full" />
                      Battery
                    </span>
                    {stats.batteryCharging && <span className="chip chip--tertiary">charging</span>}
                  </div>
                  <div className="perf-card__value">
                    {stats.batteryPct !== null ? `${stats.batteryPct}%` : 'Not reported'}
                  </div>
                  <div className="perf-card__sub">Desktop browsers often hide the battery state.</div>
                </div>

                <div className="dcard perf-card">
                  <div className="perf-card__head">
                    <span className="perf-card__label">
                      <Icon name="wifi" />
                      Connection
                    </span>
                    <span className="chip chip--primary">{stats.online ? 'Online' : 'Offline'}</span>
                  </div>
                  <div className="perf-card__value">{engineLabel(net.engine)}</div>
                  <div className="perf-card__sub">
                    Proxy {net.status} · {region}
                    {net.latency !== null ? ` · ${net.latency} ms` : ''}
                  </div>
                </div>

                <div className="dcard perf-card">
                  <div className="perf-card__head">
                    <span className="perf-card__label">
                      <Icon name="schedule" />
                      Uptime
                    </span>
                  </div>
                  <div className="perf-card__value">up {uptimeMin}m</div>
                  <div className="perf-card__sub">Time since this v4 shell loaded.</div>
                </div>

                <div className="dcard perf-card">
                  <div className="perf-card__head">
                    <span className="perf-card__label">
                      <Icon name="palette" />
                      Shell
                    </span>
                  </div>
                  <div className="perf-card__value">
                    {document.documentElement.dataset.blur === 'on' ? 'Blur on' : 'Solid surfaces'}
                  </div>
                  <div className="perf-card__sub">
                    Motion {document.documentElement.dataset.motion === 'on' ? 'on' : 'off'} · Eco{' '}
                    {document.documentElement.dataset.eco === 'on' ? 'on' : 'off'}
                  </div>
                </div>
              </div>
              <div className="panel-actions">
                <button type="button" className="btn btn--tonal" onClick={() => onOpenSettings('proxy')}>
                  <Icon name="travel_explore" />
                  Proxy engine
                </button>
                <button type="button" className="btn btn--outlined" onClick={() => onOpenSettings('server')}>
                  <Icon name="public" />
                  Global servers
                </button>
                <button type="button" className="btn btn--outlined" onClick={() => onOpenSettings('appearance')}>
                  <Icon name="palette" />
                  Appearance
                </button>
              </div>
            </div>
          )}

          {tab === 'weather' && (
            <div className="weather-tab">
              <section className="dcard weather-now">
                <span className="weather-now__icon">
                  <Icon name={weatherIcon(weather?.icon)} />
                </span>
                <div>
                  <div className="weather-now__temp">{weather ? `${weather.tempF}°F` : '--'}</div>
                  <div className="weather-now__desc">
                    {weather ? `${weather.desc}${weather.city ? ` in ${weather.city}` : ''}` : 'Weather is loading or unavailable.'}
                  </div>
                </div>
              </section>
              <section className="dcard">
                <div className="weather-info">
                  <div className="weather-stat">
                    <div className="weather-stat__label">Condition</div>
                    <div className="weather-stat__value">{weather?.desc ?? '--'}</div>
                  </div>
                  <div className="weather-stat">
                    <div className="weather-stat__label">Temperature</div>
                    <div className="weather-stat__value">{weather ? `${weather.tempF}°F` : '--'}</div>
                  </div>
                  <div className="weather-stat">
                    <div className="weather-stat__label">Location</div>
                    <div className="weather-stat__value">{weather?.city ?? '--'}</div>
                  </div>
                  <div className="weather-stat">
                    <div className="weather-stat__label">Wind</div>
                    <div className="weather-stat__value">
                      {weather && weather.windMph > 0 ? `${weather.windMph} mph ${weather.windDir}` : '--'}
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}
        </div>
      </section>
    </>
  )
}
