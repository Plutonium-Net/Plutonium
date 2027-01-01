import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import Icon from '@/ui/icon'
import Switch from '@/ui/switch'
import { useAccount } from '@/hooks/use-account'
import { useProfilePhoto } from '@/hooks/use-profile-photo'
import { useHistory } from '@/hooks/use-history'
import { useWeather, weatherIcon } from '@/shell/weather'
import { useNow, useSystemStats, greetingFor } from '@/lib/system'
import { loadApps, type AppEntry } from '@/lib/apps'
import { faviconUrl } from '@/lib/favicon'
import { SURFACES } from '@/lib/launcher'
import { pushToast } from '@/lib/toast'
import {
  WIDGET_BY_ID,
  cycleWidgetSize,
  removeWidget,
  setNotes,
  setTimerEndsAt,
  useWidgets,
  type WidgetPlacement,
  type WidgetSize,
} from '@/lib/widgets'
import { useMusicPlayer } from '@/features/hooks/use-music-player'
import { useRadioPlayer } from '@/features/hooks/use-radio-player'
import { artUrl } from '@/features/lib/music/api'
import { nextTrack, prevTrack, togglePlay, trackOf } from '@/features/lib/music/player'
import { pauseRadio, playChannel } from '@/features/lib/radio/player'
import { useSocial } from '@/features/hooks/use-social'
import { subscribePresence, type PresenceRecord } from '@/features/lib/presence/api'
import { listDrive, subscribeDrive, driveUsage, type DriveFile } from '@/features/lib/drive/db'
import { useCloak } from '@/features/hooks/use-cloak'
import { presetFor } from '@/features/lib/cloak-presets'
import { setCloakScope } from '@/features/lib/cloak'

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DOW_SHORT = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const PLAYABLES = [
  { id: 'chess', name: 'Chess', icon: 'strategy' },
  { id: 'connect4', name: 'Connect 4', icon: 'album' },
  { id: 'battleship', name: 'Battleship', icon: 'directions_boat' },
  { id: 'checkers', name: 'Checkers', icon: 'grid_on' },
]
const QUICK_SURFACES = ['games', 'ai', 'music', 'drive'].map((id) => SURFACES.find((surface) => surface.id === id)).filter(Boolean) as typeof SURFACES
const SEARCH_CHIPS = [
  { label: 'Drive', to: 'pluto://drive', icon: 'folder' },
  { label: 'Music', to: 'pluto://music', icon: 'music_note' },
  { label: 'Games', to: 'pluto://games', icon: 'sports_esports' },
  { label: 'Social', to: 'pluto://social', icon: 'groups' },
]

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return ''
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/* --------------------------------------------------------------- clock */

function ClockWidget({ size }: { size: WidgetSize }) {
  const now = useNow(1000)
  const hours = now.getHours()
  const hh = String(hours % 12 || 12).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  const ss = String(now.getSeconds()).padStart(2, '0')
  const ampm = hours >= 12 ? 'PM' : 'AM'
  const weekday = now.toLocaleDateString('en-US', { weekday: 'long' })
  const month = now.toLocaleDateString('en-US', { month: 'short' })
  const monthLong = now.toLocaleDateString('en-US', { month: 'long' })
  const day = now.getDate()
  const greeting = greetingFor(now)
  const dayPct = Math.round(((hours * 60 + now.getMinutes()) / 1440) * 100)

  if (size === 'sm') {
    return (
      <div className="wclock wclock--sm">
        <div className="wclock__sm-time" role="timer" aria-label={`${hh}:${mm} ${ampm}`}>
          <span className="wclock__sm-h">{hh}</span>
          <span className="wclock__sm-col">
            <span className="wclock__sm-m">{mm}</span>
            <span className="wclock__sm-ampm">{ampm}</span>
          </span>
        </div>
        <div className="wclock__sm-foot">
          <span>{weekday.slice(0, 3)}</span>
          <span>{month} {day}</span>
        </div>
      </div>
    )
  }

  if (size === 'md') {
    return (
      <div className="wclock wclock--md">
        <div className="wclock__md-time" role="timer" aria-label={`${hh}:${mm} ${ampm}`}>
          <span className="wclock__md-digits">{hh}:{mm}</span>
          <span className="wclock__md-ampm">{ampm}</span>
        </div>
        <div className="wclock__md-side">
          <span className="wclock__md-date">{weekday} · {month} {day}</span>
          <span className="wclock__md-greet">{greeting}</span>
          <span className="wclock__md-track" aria-hidden="true"><i style={{ width: `${dayPct}%` }} /></span>
        </div>
      </div>
    )
  }

  return (
    <div className="wclock wclock--lg">
      <div className="wclock__lg-main">
        <div className="wclock__lg-time" role="timer" aria-label={`${hh}:${mm} ${ampm}`}>
          <span className="wclock__lg-digits">{hh}:{mm}</span>
          <span className="wclock__lg-tail">
            <span className="wclock__lg-sec">{ss}</span>
            <span className="wclock__lg-ampm">{ampm}</span>
          </span>
        </div>
        <div className="wclock__lg-date">
          <span className="wclock__lg-weekday">{weekday}</span>
          <span className="wclock__lg-full">{monthLong} {day}, {now.getFullYear()}</span>
          <span className="wclock__lg-chip">{greeting}</span>
        </div>
      </div>
      <div className="wclock__lg-foot">
        <span className="wclock__lg-caption">Day progress</span>
        <span className="wclock__lg-track"><i style={{ width: `${dayPct}%` }} /></span>
        <span className="wclock__lg-pct">{dayPct}%</span>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------ calendar */

function CalendarWidget({ size }: { size: WidgetSize }) {
  const now = useNow(60_000)
  const [offset, setOffset] = useState(0)
  const [weekOffset, setWeekOffset] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const shown = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  const cells = useMemo(() => {
    const first = new Date(shown.getFullYear(), shown.getMonth(), 1)
    const start = new Date(shown.getFullYear(), shown.getMonth(), 1 - first.getDay())
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)
      return { date, out: date.getMonth() !== shown.getMonth() }
    })
  }, [shown.getFullYear(), shown.getMonth()])
  const isToday = (date: Date) =>
    date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
  const monthLabel = shown.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  const monthShort = now.toLocaleDateString('en-US', { month: 'short' })
  const year = now.getFullYear()

  if (size === 'sm') {
    const week = [-1, 0, 1].map((delta) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta))
    return (
      <div className="wcal wcal--sm">
        <div className="wcal__sm-head">
          <span>{monthShort}</span>
          <span>{year}</span>
        </div>
        <div className="wcal__sm-day">{now.getDate()}</div>
        <div className="wcal__sm-week">
          {week.map((date, index) => (
            <span key={date.toISOString()} className={index === 1 ? 'is-today' : ''}>
              <i>{DOW[date.getDay()].slice(0, 1)}</i>
              {date.getDate()}
            </span>
          ))}
        </div>
      </div>
    )
  }

  if (size === 'md') {
    const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay() + weekOffset * 7)
    const weekDays = Array.from({ length: 7 }, (_, index) => new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + index))
    const weekEnd = weekDays[6]
    const weekLabel =
      weekStart.getMonth() === weekEnd.getMonth()
        ? `${weekStart.toLocaleDateString('en-US', { month: 'short' })} ${weekStart.getDate()} – ${weekEnd.getDate()}`
        : `${weekStart.toLocaleDateString('en-US', { month: 'short' })} ${weekStart.getDate()} – ${weekEnd.toLocaleDateString('en-US', { month: 'short' })} ${weekEnd.getDate()}`
    return (
      <div className="wcal wcal--md">
        <div className="wcal__md-head">
          <button type="button" className="wcal__md-nav" onClick={() => setWeekOffset((v) => v - 1)} aria-label="Previous week">
            <Icon name="chevron_left" />
          </button>
          <span className="wcal__md-title">{weekLabel}</span>
          <button type="button" className="wcal__md-nav" onClick={() => setWeekOffset((v) => v + 1)} aria-label="Next week">
            <Icon name="chevron_right" />
          </button>
        </div>
        <div className="wcal__md-week">
          {weekDays.map((date) => (
            <span key={date.toISOString()} className={`wcal__md-day${isToday(date) ? ' is-today' : ''}`}>
              <i>{DOW_SHORT[date.getDay()]}</i>
              <strong>{date.getDate()}</strong>
            </span>
          ))}
        </div>
      </div>
    )
  }

  const selected = picked !== null ? new Date(shown.getFullYear(), shown.getMonth(), picked) : null
  return (
    <div className="wcal wcal--lg">
      <div className="wcal__lg-head">
        <button type="button" className="wcal__lg-nav" onClick={() => setOffset((v) => v - 1)} aria-label="Previous month">
          <Icon name="chevron_left" />
        </button>
        <span className="wcal__lg-title">{monthLabel}</span>
        <button type="button" className="wcal__lg-nav" onClick={() => setOffset((v) => v + 1)} aria-label="Next month">
          <Icon name="chevron_right" />
        </button>
      </div>
      <div className="wcal__lg-grid">
        {DOW.map((day) => (
          <span key={day} className="wcal__lg-dow">{day.slice(0, 3)}</span>
        ))}
        {cells.map((cell) => (
          <button
            key={cell.date.toISOString()}
            type="button"
            className={`wcal__lg-day${cell.out ? ' is-out' : ''}${isToday(cell.date) ? ' is-today' : ''}${!cell.out && picked === cell.date.getDate() ? ' is-picked' : ''}`}
            onClick={() => setPicked(cell.out ? null : cell.date.getDate())}
          >
            {cell.date.getDate()}
          </button>
        ))}
      </div>
      <div className="wcal__lg-foot">
        <span className="wcal__lg-selected">
          {selected ? selected.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : 'Tap a day to select'}
        </span>
        <button
          type="button"
          className="wcal__lg-today"
          onClick={() => {
            setOffset(0)
            setPicked(now.getDate())
          }}
        >
          Today
        </button>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------- weather */

function WeatherWidget({ size, onNavigate }: { size: WidgetSize; onNavigate: (input: string) => void }) {
  const weather = useWeather()
  const temp = weather ? `${weather.tempF}°F` : '--'
  const desc = weather ? weather.desc : 'Unavailable'
  const place = weather?.city || ''
  const wind = weather && weather.windMph > 0 ? `${weather.windMph} mph ${weather.windDir}` : 'Calm'

  if (size === 'sm') {
    return (
      <button type="button" className="wweather wweather--sm" onClick={() => onNavigate('pluto://web')}>
        <span className="wweather__sm-icon"><Icon name={weatherIcon(weather?.icon)} /></span>
        <span className="wweather__sm-temp">{temp}</span>
        <span className="wweather__sm-desc">{desc}</span>
      </button>
    )
  }

  if (size === 'md') {
    return (
      <button type="button" className="wweather wweather--md" onClick={() => onNavigate('pluto://web')}>
        <span className="wweather__md-icon"><Icon name={weatherIcon(weather?.icon)} /></span>
        <span className="wweather__md-main">
          <span className="wweather__md-top">
            <span className="wweather__md-temp">{temp}</span>
            <span className="wweather__md-desc">{desc}{place ? ` · ${place}` : ''}</span>
          </span>
          <span className="wweather__md-wind"><Icon name="air" /> {wind}</span>
        </span>
        <span className="wweather__md-arrow"><Icon name="arrow_outward" /></span>
      </button>
    )
  }

  return (
    <button type="button" className="wweather wweather--lg" onClick={() => onNavigate('pluto://web')}>
      <div className="wweather__lg-hero">
        <div className="wweather__lg-text">
          <span className="wweather__lg-temp">{temp}</span>
          <span className="wweather__lg-desc">{desc}{place ? ` · ${place}` : ''}</span>
        </div>
        <span className="wweather__lg-icon"><Icon name={weatherIcon(weather?.icon)} /></span>
      </div>
      <div className="wweather__lg-tiles">
        <span className="wweather__lg-tile">
          <span className="wweather__lg-label">Wind</span>
          <span className="wweather__lg-value">{wind}</span>
        </span>
        <span className="wweather__lg-tile">
          <span className="wweather__lg-label">Direction</span>
          <span className="wweather__lg-value">{weather?.windDir || '—'}</span>
        </span>
        <span className="wweather__lg-tile">
          <span className="wweather__lg-label">City</span>
          <span className="wweather__lg-value">{place || '—'}</span>
        </span>
      </div>
    </button>
  )
}

/* -------------------------------------------------------- now playing */

function NowPlayingWidget({ size, onNavigate }: { size: WidgetSize; onNavigate: (input: string) => void }) {
  const music = useMusicPlayer()
  const radio = useRadioPlayer()
  const track = trackOf(music)
  const musicLive = !!track && (music.state === 'playing' || music.state === 'paused' || music.state === 'loading')
  const radioLive = !musicLive && !!radio.channel && (radio.state === 'playing' || radio.state === 'paused' || radio.state === 'loading')
  const playing = music.state === 'playing' || radio.state === 'playing'
  const title = musicLive && track ? track.title : radioLive ? radio.track?.title || radio.channel?.name || 'Live radio' : 'Nothing playing'
  const sub = musicLive && track ? track.artist : radioLive ? radio.track?.artist || 'Live radio' : 'Play music or radio to see it here'
  const art = musicLive && track ? artUrl(track.artwork) ?? '' : radioLive ? radio.channel?.image ?? '' : ''
  const edition = musicLive ? 'Music' : radioLive ? 'Radio' : 'Idle'

  function onPlay() {
    if (musicLive) {
      togglePlay()
      return
    }
    if (radioLive && radio.channel) {
      if (radio.state === 'playing' || radio.state === 'loading') pauseRadio()
      else playChannel(radio.channel, radio.base)
      return
    }
    onNavigate('pluto://music')
  }

  if (size === 'sm') {
    return (
      <div className="wmedia wmedia--sm">
        <div className="wmedia__sm-art">
          {art ? <img src={art} alt="" draggable={false} /> : <Icon name="music_note" />}
          <button type="button" className="wmedia__sm-play" onClick={onPlay} aria-label={playing ? 'Pause' : 'Play'}>
            <Icon name={playing ? 'pause' : 'play_arrow'} />
          </button>
        </div>
        <div className="wmedia__sm-title">{title}</div>
        <div className="wmedia__sm-sub">{sub}</div>
      </div>
    )
  }

  if (size === 'md') {
    return (
      <div className="wmedia wmedia--md">
        <div className="wmedia__md-art">
          {art ? <img src={art} alt="" draggable={false} /> : <Icon name="music_note" />}
        </div>
        <div className="wmedia__md-info">
          <div className="wmedia__md-title">{title}</div>
          <div className="wmedia__md-sub">{sub}</div>
          <span className="wmedia__md-badge">{edition}</span>
        </div>
        <button type="button" className="wmedia__md-play" onClick={onPlay} aria-label={playing ? 'Pause' : 'Play'}>
          <Icon name={playing ? 'pause' : 'play_arrow'} />
        </button>
      </div>
    )
  }

  return (
    <div className="wmedia wmedia--lg">
      <div className="wmedia__lg-art">
        {art ? <img src={art} alt="" draggable={false} /> : <Icon name="music_note" />}
      </div>
      <div className="wmedia__lg-info">
        <span className="wmedia__lg-badge"><Icon name={musicLive ? 'music_note' : radioLive ? 'radio' : 'music_off'} /> {edition}</span>
        <div className="wmedia__lg-title">{title}</div>
        <div className="wmedia__lg-sub">{sub}</div>
        <div className="wmedia__lg-controls">
          <button type="button" onClick={() => prevTrack()} aria-label="Previous track" disabled={!musicLive}>
            <Icon name="skip_previous" />
          </button>
          <button type="button" className="is-main" onClick={onPlay} aria-label={playing ? 'Pause' : 'Play'}>
            <Icon name={playing ? 'pause' : 'play_arrow'} />
          </button>
          <button type="button" onClick={() => nextTrack()} aria-label="Next track" disabled={!musicLive}>
            <Icon name="skip_next" />
          </button>
          <button type="button" className="wmedia__lg-open" onClick={() => onNavigate('pluto://music')}>
            Open Music
          </button>
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------- system */

function SystemWidget({ size }: { size: WidgetSize }) {
  const stats = useSystemStats()
  const items = [
    {
      icon: 'developer_board',
      label: 'CPU',
      value: stats.cores ? `${stats.cores} threads` : 'n/a',
      short: stats.cores ? `${stats.cores}T` : 'n/a',
      pct: Math.min(100, stats.cores * 6),
    },
    {
      icon: 'memory',
      label: 'Memory',
      value: stats.memPct !== null ? `${stats.memPct}%` : 'n/a',
      short: stats.memPct !== null ? `${stats.memPct}%` : 'n/a',
      pct: stats.memPct ?? 0,
    },
    {
      icon: 'battery_full',
      label: 'Battery',
      value: stats.batteryPct !== null ? `${stats.batteryPct}%` : 'n/a',
      short: stats.batteryPct !== null ? `${stats.batteryPct}%` : 'n/a',
      pct: stats.batteryPct ?? 0,
    },
  ]

  if (size === 'sm') {
    return (
      <div className="wsystem wsystem--sm">
        {items.map((item) => (
          <div key={item.label} className="wsystem__sm-row">
            <Icon name={item.icon} />
            <span className="wsystem__sm-label">{item.label}</span>
            <span className="wsystem__sm-track"><i style={{ width: `${item.pct}%` }} /></span>
            <span className="wsystem__sm-val">{item.short}</span>
          </div>
        ))}
      </div>
    )
  }

  if (size === 'md') {
    return (
      <div className="wsystem wsystem--md">
        {items.map((item) => (
          <div key={item.label} className="wsystem__md-tile">
            <span className="wsystem__md-top"><Icon name={item.icon} /><span>{item.label}</span></span>
            <span className="wsystem__md-value">{item.value}</span>
            <span className="wsystem__md-track"><i style={{ width: `${item.pct}%` }} /></span>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="wsystem wsystem--lg">
      <div className="wsystem__lg-grid">
        {items.map((item) => (
          <div key={item.label} className="wsystem__lg-tile">
            <span className="wsystem__lg-ring" style={{ ['--v' as string]: item.pct }}>
              <Icon name={item.icon} />
            </span>
            <span className="wsystem__lg-label">{item.label}</span>
            <span className="wsystem__lg-value">{item.value}</span>
          </div>
        ))}
      </div>
      <div className="wsystem__lg-foot">
        <Icon name="monitor_heart" />
        Live readout from this device
      </div>
    </div>
  )
}

/* ------------------------------------------------------------ profile */

function ProfileWidget({ size, onNavigate }: { size: WidgetSize; onNavigate: (input: string) => void }) {
  const { user } = useAccount()
  const { photo } = useProfilePhoto(user)
  const display = user?.displayName || user?.email || 'Guest'
  const initials = initialsOf(display)

  const avatar = (extraClass: string) => (
    <span className={`wprofile__avatar ${extraClass}`}>
      {photo ? <img src={photo} alt="" /> : initials ? <strong>{initials}</strong> : <Icon name="person" />}
    </span>
  )

  if (size === 'sm') {
    return (
      <button type="button" className="wprofile wprofile--sm" onClick={() => onNavigate('pluto://settings?section=account')}>
        {avatar('wprofile__avatar--sm')}
        <span className="wprofile__sm-name">{display.split(' ')[0]}</span>
        <span className={`wprofile__sm-dot${user ? ' is-on' : ''}`} title={user ? 'Signed in' : 'Not signed in'} />
      </button>
    )
  }

  if (size === 'md') {
    return (
      <button type="button" className="wprofile wprofile--md" onClick={() => onNavigate('pluto://settings?section=account')}>
        {avatar('wprofile__avatar--md')}
        <span className="wprofile__md-info">
          <span className="wprofile__md-name">{display}</span>
          <span className="wprofile__md-status">
            <Icon name={user ? 'verified_user' : 'person'} fill={!!user} />
            {user ? 'Signed in and synced' : 'Not signed in'}
          </span>
        </span>
        <Icon name="chevron_right" className="wprofile__md-chevron" />
      </button>
    )
  }

  return (
    <button type="button" className="wprofile wprofile--lg" onClick={() => onNavigate('pluto://settings?section=account')}>
      {avatar('wprofile__avatar--lg')}
      <span className="wprofile__lg-info">
        <span className="wprofile__lg-name">{display}</span>
        {user?.email && display !== user.email && <span className="wprofile__lg-email">{user.email}</span>}
        <span className="wprofile__lg-status">
          <Icon name={user ? 'verified_user' : 'person'} fill={!!user} />
          {user ? 'Signed in and synced' : 'Not signed in'}
        </span>
      </span>
      <span className="wprofile__lg-cta">Account settings <Icon name="arrow_forward" /></span>
    </button>
  )
}

/* --------------------------------------------------------- quick apps */

/* Site icon from the favicon service, with the app's first letter as fallback
   until the service answers or when the site has no icon. */
function AppFavicon({ app, className }: { app: AppEntry; className: string }) {
  const src = faviconUrl(app.url)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [src])
  const hasIcon = !!src && !failed
  return (
    <span className={`${className}${hasIcon ? ' is-favicon' : ''}`}>
      {hasIcon ? (
        <img
          className="wapps__favicon"
          src={src}
          alt=""
          draggable={false}
          onError={() => setFailed(true)}
        />
      ) : (
        app.name.trim().charAt(0).toUpperCase()
      )}
    </span>
  )
}

function QuickAppsWidget({ size, onNavigate }: { size: WidgetSize; onNavigate: (input: string) => void }) {
  const [apps, setApps] = useState<AppEntry[]>([])
  useEffect(() => {
    let alive = true
    void loadApps()
      .then((list) => {
        if (alive) setApps(list.slice(0, 8))
      })
      .catch(() => {
        if (alive) setApps([])
      })
    return () => {
      alive = false
    }
  }, [])
  if (!apps.length) return <div className="wempty">Loading apps…</div>

  if (size === 'sm') {
    return (
      <div className="wapps wapps--sm">
        {apps.slice(0, 4).map((app) => (
          <button key={app.id} type="button" className="wapps__sm-item" onClick={() => onNavigate(app.url)} title={app.name} aria-label={app.name}>
            <AppFavicon app={app} className="wapps__sm-dot" />
          </button>
        ))}
      </div>
    )
  }

  if (size === 'md') {
    return (
      <div className="wapps wapps--md">
        {apps.slice(0, 4).map((app) => (
          <button key={app.id} type="button" className="wapps__md-item" onClick={() => onNavigate(app.url)} title={app.name}>
            <AppFavicon app={app} className="wapps__md-dot" />
          </button>
        ))}
      </div>
    )
  }

  return (
    <div className="wapps wapps--lg">
      {apps.map((app) => (
        <button key={app.id} type="button" className="wapps__lg-tile" onClick={() => onNavigate(app.url)} title={app.name}>
          <AppFavicon app={app} className="wapps__lg-dot" />
          <span className="wapps__lg-text">
            <span className="wapps__lg-name">{app.name}</span>
            <span className="wapps__lg-host">{hostOf(app.url)}</span>
          </span>
          <Icon name="arrow_outward" />
        </button>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------- search */

function SearchWidget({ size, onNavigate }: { size: WidgetSize; onNavigate: (input: string) => void }) {
  const [query, setQuery] = useState('')
  function onSubmit(event: FormEvent) {
    event.preventDefault()
    const value = query.trim()
    if (!value) return
    onNavigate(value)
    setQuery('')
  }

  if (size === 'sm') {
    return (
      <form className="wsearch wsearch--sm" onSubmit={onSubmit}>
        <span className="wsearch__sm-box">
          <Icon name="search" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search"
            aria-label="Search or type an address"
          />
        </span>
      </form>
    )
  }

  if (size === 'md') {
    return (
      <form className="wsearch wsearch--md" onSubmit={onSubmit}>
        <span className="wsearch__md-box">
          <Icon name="search" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search or type an address"
            aria-label="Search or type an address"
          />
          <button type="submit" className="wsearch__md-go" aria-label="Search" disabled={!query.trim()}>
            <Icon name="arrow_forward" />
          </button>
        </span>
      </form>
    )
  }

  return (
    <div className="wsearch wsearch--lg">
      <div className="wsearch__lg-head">
        <span className="wsearch__lg-title">Where to?</span>
        <span className="wsearch__lg-sub">Search the web or type an address</span>
      </div>
      <form className="wsearch__lg-form" onSubmit={onSubmit}>
        <span className="wsearch__lg-box">
          <Icon name="search" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search or enter a URL"
            aria-label="Search or type an address"
          />
        </span>
        <button type="submit" className="wsearch__lg-go" disabled={!query.trim()}>
          Go <Icon name="arrow_forward" />
        </button>
      </form>
      <div className="wsearch__lg-chips">
        {SEARCH_CHIPS.map((chip) => (
          <button key={chip.label} type="button" className="wsearch__lg-chip" onClick={() => onNavigate(chip.to)}>
            <Icon name={chip.icon} /> {chip.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/* ----------------------------------------------------------- launcher */

function LauncherWidget({
  size,
  onOpenLauncher,
  onNavigate,
}: {
  size: WidgetSize
  onOpenLauncher: () => void
  onNavigate: (input: string) => void
}) {
  if (size === 'sm') {
    return (
      <button type="button" className="wlauncher wlauncher--sm" onClick={onOpenLauncher}>
        <span className="wlauncher__sm-icon"><Icon name="apps" /></span>
        <span className="wlauncher__sm-label">Launcher</span>
        <span className="wlauncher__sm-sub">Alt</span>
      </button>
    )
  }

  if (size === 'md') {
    return (
      <div className="wlauncher wlauncher--md">
        <button type="button" className="wlauncher__md-open" onClick={onOpenLauncher}>
          <Icon name="apps" />
          <span>Open launcher</span>
          <span className="kbd">Alt</span>
        </button>
        <div className="wlauncher__md-icons">
          {QUICK_SURFACES.map((surface) => (
            <button
              key={surface.id}
              type="button"
              className="wlauncher__md-icon"
              onClick={() => onNavigate(`pluto://${surface.id}`)}
              title={surface.title}
              aria-label={surface.title}
            >
              <Icon name={surface.icon} />
            </button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="wlauncher wlauncher--lg">
      <button type="button" className="wlauncher__lg-hero" onClick={onOpenLauncher}>
        <span className="wlauncher__lg-hero-icon"><Icon name="apps" /></span>
        <span className="wlauncher__lg-hero-text">
          <span className="wlauncher__lg-hero-title">Open launcher</span>
          <span className="wlauncher__lg-hero-sub">All apps, pages and shortcuts in one place</span>
        </span>
        <span className="wlauncher__lg-kbd">Alt</span>
      </button>
      <div className="wlauncher__lg-grid">
        {QUICK_SURFACES.map((surface) => (
          <button
            key={surface.id}
            type="button"
            className="wlauncher__lg-tile"
            onClick={() => onNavigate(`pluto://${surface.id}`)}
            title={surface.title}
          >
            <span className="wlauncher__lg-tile-icon"><Icon name={surface.icon} /></span>
            <span className="wlauncher__lg-tile-name">{surface.title}</span>
            <Icon name="arrow_outward" />
          </button>
        ))}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------ presence */

function PresenceWidget({ size, onNavigate }: { size: WidgetSize; onNavigate: (input: string) => void }) {
  const social = useSocial()
  const [presence, setPresence] = useState<Record<string, PresenceRecord>>({})
  const friendUids = useMemo(() => social.friends.map((friend) => friend.uid), [social.friends])
  const key = friendUids.join(',')
  useEffect(() => {
    if (social.status !== 'ready' || !friendUids.length) {
      setPresence({})
      return
    }
    return subscribePresence(friendUids, setPresence, 15_000)
    // friendUids is keyed by its joined string so the list identity does not retrigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [social.status, key])

  if (social.status === 'signed-out') return <div className="wempty">Sign in to see who is online.</div>
  if (social.status === 'loading') return <div className="wempty">Loading friends…</div>
  if (social.status === 'needs-handle') return <div className="wempty">Claim a handle in Social first.</div>

  const online = social.friends.filter((friend) => presence[friend.uid])
  const avatarOf = (friend: (typeof social.friends)[number]) => (
    <span className="wpresence__avatar">
      {friend.photoUrl ? <img src={friend.photoUrl} alt="" /> : initialsOf(friend.name || friend.handle)}
      <i />
    </span>
  )

  if (size === 'sm') {
    return (
      <div className="wpresence wpresence--sm">
        <span className="wpresence__sm-count">{online.length}</span>
        <span className="wpresence__sm-label">online now</span>
        {online.length > 0 ? (
          <div className="wpresence__sm-stack">
            {online.slice(0, 3).map((friend) => (
              <button key={friend.uid} type="button" onClick={() => onNavigate('pluto://members')} title={friend.name || friend.handle}>
                {avatarOf(friend)}
              </button>
            ))}
          </div>
        ) : (
          <span className="wpresence__sm-none">Nobody around</span>
        )}
      </div>
    )
  }

  if (size === 'md') {
    return (
      <div className="wpresence wpresence--md">
        <div className="wpresence__md-summary">
          <span className="wpresence__md-count">{online.length}</span>
          <span className="wpresence__md-label">of {social.friends.length} online</span>
        </div>
        <div className="wpresence__md-avatars">
          {online.length > 0 ? (
            online.slice(0, 4).map((friend) => (
              <button key={friend.uid} type="button" onClick={() => onNavigate('pluto://members')} title={friend.name || friend.handle}>
                {avatarOf(friend)}
              </button>
            ))
          ) : (
            <span className="wpresence__md-none">No friends online</span>
          )}
        </div>
        <div className="wpresence__md-foot">
          <span className="chip chip--primary">{social.requests.length} requests</span>
          <button type="button" className="wpresence__md-open" onClick={() => onNavigate('pluto://members')} aria-label="Open Social">
            <Icon name="arrow_forward" />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="wpresence wpresence--lg">
      <div className="wpresence__lg-head">
        <div className="wpresence__lg-summary">
          <span className="wpresence__lg-count">{online.length}</span>
          <span className="wpresence__lg-label">of {social.friends.length} friends online</span>
        </div>
        <span className="chip chip--primary">{social.requests.length} requests</span>
      </div>
      {online.length > 0 ? (
        <div className="wpresence__lg-grid">
          {online.slice(0, 4).map((friend) => (
            <button
              key={friend.uid}
              type="button"
              className="wpresence__lg-row"
              onClick={() => onNavigate('pluto://members')}
              title={`${friend.name} is online`}
            >
              {avatarOf(friend)}
              <span className="wpresence__lg-name">{friend.name || friend.handle}</span>
              <span className="wpresence__lg-tag">Online</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="wpresence__lg-none">No friends online right now.</div>
      )}
      <div className="wpresence__lg-foot">
        <button type="button" className="btn btn--tonal wpresence__lg-btn" onClick={() => onNavigate('pluto://members')}>
          Open Social <Icon name="arrow_forward" />
        </button>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------- recent */

function RecentWidget({ size, onNavigate }: { size: WidgetSize; onNavigate: (input: string) => void }) {
  const history = useHistory()
  if (!history.length) return <div className="wempty">Your recent pages will show up here.</div>

  if (size === 'sm') {
    const latest = history[0]
    return (
      <button type="button" className="wrecent wrecent--sm" onClick={() => onNavigate(latest.href)}>
        <span className="wrecent__sm-icon"><Icon name={latest.type === 'search' ? 'search' : 'public'} /></span>
        <span className="wrecent__sm-title">{latest.title}</span>
        <span className="wrecent__sm-sub">{hostOf(latest.href)}</span>
        <Icon name="arrow_forward" className="wrecent__sm-arrow" />
      </button>
    )
  }

  if (size === 'md') {
    return (
      <div className="wrecent wrecent--md">
        {history.slice(0, 2).map((entry) => (
          <button key={entry.id} type="button" className="wrecent__md-card" onClick={() => onNavigate(entry.href)}>
            <span className="wrecent__md-icon"><Icon name={entry.type === 'search' ? 'search' : 'public'} /></span>
            <span className="wrecent__md-title">{entry.title}</span>
            <span className="wrecent__md-sub">{hostOf(entry.href)}</span>
          </button>
        ))}
      </div>
    )
  }

  return (
    <div className="wrecent wrecent--lg">
      <div className="wrecent__lg-head">
        <Icon name="history" />
        Latest activity
      </div>
      <div className="wrecent__lg-list">
        {history.slice(0, 5).map((entry, index) => (
          <button key={entry.id} type="button" className="wrecent__lg-row" onClick={() => onNavigate(entry.href)}>
            <span className="wrecent__lg-index">{String(index + 1).padStart(2, '0')}</span>
            <span className="wrecent__lg-icon"><Icon name={entry.type === 'search' ? 'search' : 'public'} /></span>
            <span className="wrecent__lg-text">
              <span className="wrecent__lg-title">{entry.title}</span>
              <span className="wrecent__lg-sub">{hostOf(entry.href)}</span>
            </span>
            <Icon name="arrow_outward" className="wrecent__lg-go" />
          </button>
        ))}
      </div>
    </div>
  )
}

/* --------------------------------------------------------------- notes */

function NotesWidget({ size }: { size: WidgetSize }) {
  const { notes } = useWidgets()
  const count = notes.length

  if (size === 'sm') {
    return (
      <div className="wnoteswrap wnoteswrap--sm">
        <textarea
          className="wnotes wn--sm"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Quick note…"
          aria-label="Notes"
        />
      </div>
    )
  }

  if (size === 'md') {
    return (
      <div className="wnoteswrap wnoteswrap--md">
        <textarea
          className="wnotes wn--md"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Write a quick note…"
          aria-label="Notes"
        />
        <div className="wnotes__md-foot">
          <span>{count} / 4000</span>
          <span>Saved to your account</span>
        </div>
      </div>
    )
  }

  return (
    <div className="wnoteswrap wnoteswrap--lg">
      <div className="wnotes__lg-toolbar">
        <span className="wnotes__lg-title"><Icon name="edit_note" /> Scratchpad</span>
        <button type="button" className="wnotes__lg-clear" onClick={() => setNotes('')} disabled={!notes.length}>
          Clear
        </button>
      </div>
      <textarea
        className="wnotes wn--lg"
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
        placeholder="Jot down an idea, a link or a reminder…"
        aria-label="Notes"
      />
      <div className="wnotes__lg-foot">
        <span>{count} characters</span>
        <span className="wnotes__lg-saved"><Icon name="check_circle" /> Saved</span>
      </div>
    </div>
  )
}

/* --------------------------------------------------------------- timer */

function clockText(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function TimerWidget({ size }: { size: WidgetSize }) {
  const { timerEndsAt } = useWidgets()
  const now = useNow(1000)
  const [minutes, setMinutes] = useState('5')
  const [totalMs, setTotalMs] = useState<number | null>(null)
  const fired = useRef(false)
  const remaining = timerEndsAt !== null ? timerEndsAt - now.getTime() : 0
  const done = timerEndsAt !== null && remaining <= 0
  const running = timerEndsAt !== null

  useEffect(() => {
    if (timerEndsAt === null) {
      fired.current = false
      return
    }
    if (done && !fired.current) {
      fired.current = true
      pushToast('Timer finished', 'timer')
    }
  }, [done, timerEndsAt])

  function start(valueMinutes?: number) {
    const raw = valueMinutes ?? Number(minutes)
    const value = Math.max(1, Math.min(600, Math.round(raw || 0)))
    const ms = value * 60_000
    setTotalMs(ms)
    setMinutes(String(value))
    setTimerEndsAt(Date.now() + ms)
    fired.current = false
  }

  function addMinute() {
    if (timerEndsAt === null) return
    setTotalMs((total) => (total ?? 0) + 60_000)
    setTimerEndsAt(Math.max(Date.now(), timerEndsAt) + 60_000)
  }

  const timeText = running ? clockText(remaining) : '--:--'
  const pct = running && totalMs ? Math.max(0, Math.min(100, (remaining / totalMs) * 100)) : 0

  if (size === 'sm') {
    return (
      <div className="wtimer wtimer--sm">
        <div className={`wtimer__sm-time${done ? ' is-done' : ''}`}>{timeText}</div>
        {!running ? (
          <div className="wtimer__sm-controls">
            <input
              type="number"
              min={1}
              max={600}
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
              aria-label="Minutes"
              className="wtimer__sm-input"
            />
            <span className="wtimer__sm-unit">min</span>
            <button type="button" className="wtimer__sm-start" onClick={() => start()} aria-label="Start timer">
              <Icon name="play_arrow" />
            </button>
          </div>
        ) : (
          <div className="wtimer__sm-controls">
            <span className="wtimer__sm-label">{done ? "Time's up!" : 'Running'}</span>
            <button type="button" className="wtimer__sm-reset" onClick={() => setTimerEndsAt(null)}>
              Reset
            </button>
          </div>
        )}
      </div>
    )
  }

  if (size === 'md') {
    return (
      <div className="wtimer wtimer--md">
        <div className={`wtimer__md-time${done ? ' is-done' : ''}`}>{timeText}</div>
        <div className="wtimer__md-side">
          {!running ? (
            <>
              <span className="wtimer__md-label">Set minutes</span>
              <div className="wtimer__md-controls">
                <input
                  type="number"
                  min={1}
                  max={600}
                  value={minutes}
                  onChange={(event) => setMinutes(event.target.value)}
                  aria-label="Minutes"
                  className="wtimer__md-input"
                />
                <span className="wtimer__md-unit">min</span>
                <button type="button" className="btn btn--filled wtimer__md-btn" onClick={() => start()}>
                  Start
                </button>
              </div>
            </>
          ) : (
            <>
              <span className="wtimer__md-label">{done ? "Time's up!" : 'Counting down'}</span>
              <div className="wtimer__md-controls">
                <button type="button" className="btn btn--outlined wtimer__md-btn" onClick={() => setTimerEndsAt(null)}>
                  Reset
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="wtimer wtimer--lg">
      <div className="wtimer__lg-main">
        <div className={`wtimer__lg-time${done ? ' is-done' : ''}`}>{timeText}</div>
        <span className="wtimer__lg-status">{done ? "Time's up!" : running ? 'Counting down' : 'Ready to start'}</span>
        <div className="wtimer__lg-track" aria-hidden="true">
          <i style={{ width: `${running ? pct : 100}%` }} />
        </div>
      </div>
      {!running ? (
        <div className="wtimer__lg-setup">
          <div className="wtimer__lg-presets">
            {[1, 5, 10, 25].map((preset) => (
              <button
                key={preset}
                type="button"
                className={`wtimer__lg-chip${Number(minutes) === preset ? ' is-selected' : ''}`}
                onClick={() => start(preset)}
              >
                {preset}m
              </button>
            ))}
          </div>
          <div className="wtimer__lg-custom">
            <input
              type="number"
              min={1}
              max={600}
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
              aria-label="Minutes"
              className="wtimer__lg-input"
            />
            <span className="wtimer__lg-unit">min</span>
            <button type="button" className="btn btn--filled wtimer__lg-btn" onClick={() => start()}>
              Start
            </button>
          </div>
        </div>
      ) : (
        <div className="wtimer__lg-actions">
          <button type="button" className="btn btn--tonal wtimer__lg-btn" onClick={addMinute} disabled={done}>
            <Icon name="add" /> 1 minute
          </button>
          <button type="button" className="btn btn--outlined wtimer__lg-btn" onClick={() => setTimerEndsAt(null)}>
            Reset
          </button>
        </div>
      )}
    </div>
  )
}

/* --------------------------------------------------------------- drive */

function DriveWidget({ size, onNavigate }: { size: WidgetSize; onNavigate: (input: string) => void }) {
  const { user } = useAccount()
  const [files, setFiles] = useState<DriveFile[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!user) {
      setFiles(null)
      return
    }
    let alive = true
    setError(false)
    const load = () => {
      void listDrive()
        .then((data) => {
          if (alive) {
            setFiles([...data.files].sort((a, b) => b.updatedAt - a.updatedAt))
            setError(false)
          }
        })
        .catch(() => {
          if (alive) setError(true)
        })
    }
    load()
    const unsubscribe = subscribeDrive(load)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, 60_000)
    return () => {
      alive = false
      unsubscribe()
      window.clearInterval(timer)
    }
  }, [user])

  if (!user) return <div className="wempty">Sign in to see your Drive files.</div>
  if (!files) return <div className="wempty">{error ? 'Could not load Drive.' : 'Loading Drive…'}</div>
  const usage = formatBytes(driveUsage(files))

  if (size === 'sm') {
    return (
      <button type="button" className="wdrive wdrive--sm" onClick={() => onNavigate('pluto://drive')}>
        <span className="wdrive__sm-icon"><Icon name="folder" /></span>
        <span className="wdrive__sm-count">{files.length}</span>
        <span className="wdrive__sm-label">files · {usage}</span>
      </button>
    )
  }

  if (size === 'md') {
    const latest = files[0]
    return (
      <div className="wdrive wdrive--md">
        <div className="wdrive__md-summary">
          <span className="wdrive__md-icon"><Icon name="folder" /></span>
          <span className="wdrive__md-meta">
            <span className="wdrive__md-count">{files.length} files</span>
            <span className="wdrive__md-usage">{usage} used</span>
          </span>
          <button type="button" className="wdrive__md-open" onClick={() => onNavigate('pluto://drive')}>
            Open
          </button>
        </div>
        <div className="wdrive__md-latest">
          {latest ? (
            <button type="button" className="wdrive__md-file" onClick={() => onNavigate('pluto://drive')}>
              <Icon name="description" />
              <span className="wdrive__md-file-text">
                <span className="wdrive__md-file-name">{latest.name}</span>
                <span className="wdrive__md-file-size">{formatBytes(latest.size)}</span>
              </span>
            </button>
          ) : (
            <span className="wdrive__md-empty">No files yet</span>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="wdrive wdrive--lg">
      <div className="wdrive__lg-head">
        <span className="wdrive__lg-icon"><Icon name="folder" /></span>
        <span className="wdrive__lg-meta">
          <span className="wdrive__lg-count">{files.length} files</span>
          <span className="wdrive__lg-usage">{usage} used</span>
        </span>
        <button type="button" className="btn btn--tonal wdrive__lg-open" onClick={() => onNavigate('pluto://drive')}>
          Open Drive
        </button>
      </div>
      {files.length ? (
        <div className="wdrive__lg-list">
          {files.slice(0, 4).map((file) => (
            <button key={file.id} type="button" className="wdrive__lg-row" onClick={() => onNavigate('pluto://drive')}>
              <span className="wdrive__lg-row-icon"><Icon name="description" /></span>
              <span className="wdrive__lg-row-name">{file.name}</span>
              <span className="wdrive__lg-row-size">{formatBytes(file.size)}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="wempty">No files in Drive yet.</div>
      )}
    </div>
  )
}

/* ----------------------------------------------------------- playables */

function PlayablesWidget({ size, onNavigate }: { size: WidgetSize; onNavigate: (input: string) => void }) {
  if (size === 'sm') {
    return (
      <div className="wplayables wplayables--sm">
        {PLAYABLES.map((game) => (
          <button
            key={game.id}
            type="button"
            className="wplayables__sm-game"
            onClick={() => onNavigate(`pluto://playables#${game.id}`)}
            title={game.name}
            aria-label={game.name}
          >
            <Icon name={game.icon} />
          </button>
        ))}
      </div>
    )
  }

  if (size === 'md') {
    return (
      <div className="wplayables wplayables--md">
        {PLAYABLES.map((game) => (
          <button
            key={game.id}
            type="button"
            className="wplayables__md-game"
            onClick={() => onNavigate(`pluto://playables#${game.id}`)}
          >
            <Icon name={game.icon} />
            <span>{game.name}</span>
          </button>
        ))}
      </div>
    )
  }

  return (
    <div className="wplayables wplayables--lg">
      <div className="wplayables__lg-grid">
        {PLAYABLES.map((game) => (
          <button
            key={game.id}
            type="button"
            className="wplayables__lg-game"
            onClick={() => onNavigate(`pluto://playables#${game.id}`)}
          >
            <span className="wplayables__lg-game-icon"><Icon name={game.icon} /></span>
            <span className="wplayables__lg-game-text">
              <span className="wplayables__lg-game-name">{game.name}</span>
              <span className="wplayables__lg-game-sub">Play now</span>
            </span>
            <Icon name="arrow_forward" />
          </button>
        ))}
      </div>
      <button type="button" className="wplayables__lg-invite" onClick={() => onNavigate('pluto://members')}>
        <span className="wplayables__lg-invite-icon"><Icon name="person_add" /></span>
        <span className="wplayables__lg-invite-text">
          <span className="wplayables__lg-invite-title">Invite a friend</span>
          <span className="wplayables__lg-invite-sub">Play together in a room</span>
        </span>
        <Icon name="arrow_forward" />
      </button>
    </div>
  )
}

/* --------------------------------------------------------------- cloak */

function CloakWidget({ size, onNavigate }: { size: WidgetSize; onNavigate: (input: string) => void }) {
  const cloak = useCloak()
  const preset = presetFor(cloak.target)
  const active = cloak.target !== 'none' && cloak.global
  const title = cloak.target === 'none' ? 'No disguise' : preset?.name ?? cloak.target
  const sub = active ? 'Global cloak is on' : cloak.global ? 'Global cloak on, no target' : 'Global cloak is off'
  const toggle = <Switch checked={cloak.global} onChange={(next) => setCloakScope('global', next)} label="Global cloak" />

  if (size === 'sm') {
    return (
      <div className="wcloak wcloak--sm">
        <span className={`wcloak__sm-badge${active ? ' is-on' : ''}`}>
          <Icon name={active ? 'visibility_off' : 'visibility'} />
        </span>
        <span className="wcloak__sm-title">{title}</span>
        <span className="wcloak__sm-toggle">{toggle}<span>Global</span></span>
      </div>
    )
  }

  if (size === 'md') {
    return (
      <div className="wcloak wcloak--md">
        <span className={`wcloak__md-badge${active ? ' is-on' : ''}`}>
          <Icon name={active ? 'visibility_off' : 'visibility'} />
        </span>
        <div className="wcloak__md-text">
          <span className="wcloak__md-title">{title}</span>
          <span className="wcloak__md-sub">{sub}</span>
        </div>
        <div className="wcloak__md-actions">
          {toggle}
          <button
            type="button"
            className="wcloak__md-open"
            onClick={() => onNavigate('pluto://settings?section=cloaking')}
            aria-label="Cloaking settings"
          >
            <Icon name="open_in_new" />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="wcloak wcloak--lg">
      <div className="wcloak__lg-top">
        <span className={`wcloak__lg-badge${active ? ' is-on' : ''}`}>
          <Icon name={active ? 'visibility_off' : 'visibility'} />
        </span>
        <div className="wcloak__lg-text">
          <span className="wcloak__lg-eyebrow">Current disguise</span>
          <span className="wcloak__lg-title">{title}</span>
          <span className="wcloak__lg-sub">{sub}</span>
        </div>
        {toggle}
      </div>
      <p className="wcloak__lg-note">
        Cloak changes how pages see your identity. Turn the global switch on to apply the selected disguise everywhere.
      </p>
      <div className="wcloak__lg-foot">
        <span className={`wcloak__lg-state${active ? ' is-on' : ''}`}>
          <Icon name={active ? 'shield' : 'shield_outlined'} /> {active ? 'Protection active' : 'Protection off'}
        </span>
        <button
          type="button"
          className="btn btn--tonal wcloak__lg-btn"
          onClick={() => onNavigate('pluto://settings?section=cloaking')}
        >
          Cloaking settings
        </button>
      </div>
    </div>
  )
}

/* --------------------------------------------------------------- card */

export default function WidgetView({
  placement,
  onNavigate,
  onOpenLauncher,
  onDragStart,
  onCycleSize,
  editing = false,
}: {
  placement: WidgetPlacement
  onNavigate: (input: string) => void
  onOpenLauncher: () => void
  onDragStart?: (event: ReactPointerEvent<HTMLElement>) => void
  onCycleSize?: () => void
  editing?: boolean
}) {
  const meta = WIDGET_BY_ID.get(placement.id)
  if (!meta) return null
  const nextSize = { sm: '1×2', md: '2×3', lg: '1×1' }[placement.size]
  const { size } = placement

  let body: ReactNode = null
  switch (placement.id) {
    case 'clock':
      body = <ClockWidget size={size} />
      break
    case 'calendar':
      body = <CalendarWidget size={size} />
      break
    case 'weather':
      body = <WeatherWidget size={size} onNavigate={onNavigate} />
      break
    case 'now-playing':
      body = <NowPlayingWidget size={size} onNavigate={onNavigate} />
      break
    case 'system':
      body = <SystemWidget size={size} />
      break
    case 'profile':
      body = <ProfileWidget size={size} onNavigate={onNavigate} />
      break
    case 'quick-apps':
      body = <QuickAppsWidget size={size} onNavigate={onNavigate} />
      break
    case 'search':
      body = <SearchWidget size={size} onNavigate={onNavigate} />
      break
    case 'launcher':
      body = <LauncherWidget size={size} onOpenLauncher={onOpenLauncher} onNavigate={onNavigate} />
      break
    case 'presence':
      body = <PresenceWidget size={size} onNavigate={onNavigate} />
      break
    case 'recent':
      body = <RecentWidget size={size} onNavigate={onNavigate} />
      break
    case 'notes':
      body = <NotesWidget size={size} />
      break
    case 'timer':
      body = <TimerWidget size={size} />
      break
    case 'drive':
      body = <DriveWidget size={size} onNavigate={onNavigate} />
      break
    case 'playables':
      body = <PlayablesWidget size={size} onNavigate={onNavigate} />
      break
    case 'cloak':
      body = <CloakWidget size={size} onNavigate={onNavigate} />
      break
  }

  return (
    <section
      className={`wcard wcard--${placement.id} wcard--${placement.size}${editing ? ' is-editing' : ''}`}
      aria-label={meta.name}
    >
      <header
        className={`wcard__head${onDragStart ? ' is-draggable' : ''}`}
        onPointerDown={(event) => {
          if (!onDragStart) return
          if (event.target instanceof Element && event.target.closest('button')) return
          onDragStart(event)
        }}
      >
        <span className="wcard__title">
          <Icon name={meta.icon} />
          {meta.name}
        </span>
        {editing && (
          <span className="wcard__actions">
            <button
              type="button"
              className="wcard__btn"
              onClick={() => (onCycleSize ? onCycleSize() : cycleWidgetSize(placement.id))}
              title={`Make ${nextSize}`}
              aria-label={`Make ${meta.name} ${nextSize}`}
            >
              <Icon name="aspect_ratio" />
            </button>
            <button
              type="button"
              className="wcard__btn"
              onClick={() => removeWidget(placement.id)}
              title="Remove widget"
              aria-label={`Remove ${meta.name}`}
            >
              <Icon name="close" />
            </button>
          </span>
        )}
      </header>
      <div className="wcard__body">{body}</div>
    </section>
  )
}
