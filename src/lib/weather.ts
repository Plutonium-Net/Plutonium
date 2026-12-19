// Current conditions for the home dock's weather section. The API worker does
// geolocation + weather in one call; with no ip parameter it falls back to the
// caller's own address, so nothing here has to know where the user is.

export type WeatherIconId =
  | 'sun'
  | 'partly'
  | 'cloud'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'thunder'

export type WeatherNow = {
  icon: WeatherIconId
  color: string
  desc: string
  tempF: number
  windMph: number
  windDir: string
  city: string | null
}

const API_BASE = 'https://api.plutoniumnet.work'
const CACHE_KEY = 'plu_weather_cache'
const CACHE_MS = 10 * 60 * 1000

type CodeStyle = { icon: WeatherIconId; color: string }

// WMO weather codes, which is what the worker passes back in weather_code.
const CODE_STYLES: Record<number, CodeStyle> = {
  0: { icon: 'sun', color: '#f6d365' },
  1: { icon: 'partly', color: '#f6d365' },
  2: { icon: 'partly', color: '#d4d4d8' },
  3: { icon: 'cloud', color: '#9ca3af' },
  45: { icon: 'fog', color: '#9ca3af' },
  48: { icon: 'fog', color: '#9ca3af' },
  51: { icon: 'drizzle', color: '#60a5fa' },
  53: { icon: 'drizzle', color: '#3b82f6' },
  55: { icon: 'drizzle', color: '#2563eb' },
  56: { icon: 'drizzle', color: '#60a5fa' },
  57: { icon: 'drizzle', color: '#2563eb' },
  61: { icon: 'rain', color: '#3b82f6' },
  63: { icon: 'rain', color: '#2563eb' },
  65: { icon: 'rain', color: '#1e40af' },
  66: { icon: 'rain', color: '#3b82f6' },
  67: { icon: 'rain', color: '#1e40af' },
  71: { icon: 'snow', color: '#bae6fd' },
  73: { icon: 'snow', color: '#bae6fd' },
  75: { icon: 'snow', color: '#7dd3fc' },
  77: { icon: 'snow', color: '#bae6fd' },
  80: { icon: 'rain', color: '#3b82f6' },
  81: { icon: 'rain', color: '#2563eb' },
  82: { icon: 'rain', color: '#1e40af' },
  85: { icon: 'snow', color: '#7dd3fc' },
  86: { icon: 'snow', color: '#38bdf8' },
  95: { icon: 'thunder', color: '#facc15' },
  96: { icon: 'thunder', color: '#eab308' },
  99: { icon: 'thunder', color: '#ca8a04' },
}

export function styleForCode(code: number): CodeStyle {
  return CODE_STYLES[code] ?? { icon: 'cloud', color: '#9ca3af' }
}

export function describeCode(code: number): string {
  return DESCRIPTIONS[code] ?? 'Unknown'
}

// Used by the direct fallback below, which gets a bare code instead of the
// worker's ready-made condition text.
const DESCRIPTIONS: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Dense drizzle',
  56: 'Freezing drizzle',
  57: 'Freezing drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  66: 'Freezing rain',
  67: 'Freezing rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Rain showers',
  81: 'Rain showers',
  82: 'Violent showers',
  85: 'Snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm',
  99: 'Thunderstorm',
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']

function compass(degrees: number) {
  if (!Number.isFinite(degrees)) return ''
  return COMPASS[Math.round(degrees / 22.5) % 16]
}

function normalize(payload: unknown): WeatherNow | null {
  const data = payload as {
    location?: { city?: unknown }
    weather?: {
      condition?: unknown
      weather_code?: unknown
      temperature_f?: unknown
      wind_mph?: unknown
      wind_direction?: unknown
    }
  } | null

  const weather = data?.weather
  const temp = Number(weather?.temperature_f)
  if (!weather || !Number.isFinite(temp)) return null

  const code = Number(weather.weather_code)
  const style = styleForCode(Number.isFinite(code) ? code : -1)

  return {
    icon: style.icon,
    color: style.color,
    desc: typeof weather.condition === 'string' ? weather.condition : 'Unknown',
    tempF: Math.round(temp),
    windMph: Math.round(Number(weather.wind_mph) || 0),
    windDir: compass(Number(weather.wind_direction)),
    city: typeof data?.location?.city === 'string' ? data.location.city : null,
  }
}

/** Whatever is cached, for a first paint without waiting on the network. */
export function peekWeather(): WeatherNow | null {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { at?: unknown; now?: WeatherNow }
    if (typeof parsed.at !== 'number' || Date.now() - parsed.at > CACHE_MS) return null
    return parsed.now ?? null
  } catch {
    return null
  }
}

function cache(weather: WeatherNow) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), now: weather }))
  } catch {
  }
}

type GeoHit = { lat: number; lon: number; city: string | null }

function coords(lat: unknown, lon: unknown, city: unknown): GeoHit | null {
  const latitude = Number(lat)
  const longitude = Number(lon)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  return { lat: latitude, lon: longitude, city: typeof city === 'string' ? city : null }
}

// Both providers answer a self-lookup, so no IP has to be known here. They are
// tried in turn because either one can rate-limit a given connection.
async function locateDirect(): Promise<GeoHit | null> {
  const providers: Array<() => Promise<GeoHit | null>> = [
    async () => {
      const res = await fetch('https://ipwho.is/', { headers: { Accept: 'application/json' } })
      if (!res.ok) return null
      const data = (await res.json()) as Record<string, unknown>
      if (data.success === false) return null
      return coords(data.latitude, data.longitude, data.city)
    },
    async () => {
      const res = await fetch('https://free.freeipapi.com/api/v1/json/', { headers: { Accept: 'application/json' } })
      if (!res.ok) return null
      const data = (await res.json()) as Record<string, unknown>
      return coords(data.latitude, data.longitude, data.cityName)
    },
  ]

  for (const provider of providers) {
    try {
      const hit = await provider()
      if (hit) return hit
    } catch {
    }
  }
  return null
}

// Straight from the browser, the same way the Crafted Gamz nav does it: locate
// this connection, then ask Open-Meteo for its current conditions. Covers local
// development (no CF-Connecting-IP) and any day the worker call fails.
async function loadDirect(): Promise<WeatherNow | null> {
  const geo = await locateDirect()
  if (!geo) return null

  const lat = geo.lat
  const lon = geo.lon

  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.searchParams.set('latitude', String(lat))
  url.searchParams.set('longitude', String(lon))
  url.searchParams.set('current', 'temperature_2m,weather_code,wind_speed_10m,wind_direction_10m')
  url.searchParams.set('temperature_unit', 'fahrenheit')
  url.searchParams.set('wind_speed_unit', 'mph')
  url.searchParams.set('timezone', 'auto')

  const res = await fetch(url.toString(), { headers: { Accept: 'application/json' } })
  if (!res.ok) return null
  const current = ((await res.json()) as { current?: Record<string, unknown> }).current
  const temp = Number(current?.temperature_2m)
  if (!current || !Number.isFinite(temp)) return null

  const code = Number(current.weather_code)
  const style = styleForCode(Number.isFinite(code) ? code : -1)

  return {
    icon: style.icon,
    color: style.color,
    desc: DESCRIPTIONS[code] ?? 'Unknown',
    tempF: Math.round(temp),
    windMph: Math.round(Number(current.wind_speed_10m) || 0),
    windDir: compass(Number(current.wind_direction_10m)),
    city: geo.city,
  }
}

export async function loadWeather(): Promise<WeatherNow | null> {
  const cached = peekWeather()
  if (cached) return cached

  let weather: WeatherNow | null = null
  try {
    const res = await fetch(`${API_BASE}/weather`, { headers: { Accept: 'application/json' } })
    if (res.ok) weather = normalize(await res.json())
  } catch {
    weather = null
  }

  if (!weather) {
    try {
      weather = await loadDirect()
    } catch {
      weather = null
    }
  }

  if (weather) cache(weather)
  return weather
}
