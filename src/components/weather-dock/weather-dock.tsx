import { useEffect, useState } from 'react'
import WeatherIcon from './weather-icon'
import { loadWeather, peekWeather, type WeatherIconId, type WeatherNow } from '@/lib/weather'
import './weather-dock.css'

/* One colour per condition, so the icon reads at a glance. */
const ICON_COLORS: Record<WeatherIconId, string> = {
  sun: '#ffc247',
  partly: '#ffd27a',
  cloud: '#c3c9d4',
  fog: '#9aa3b0',
  drizzle: '#7fb8ff',
  rain: '#5aa2ff',
  snow: '#bfe6ff',
  thunder: '#ffd166',
}

export default function WeatherDock() {
  const [weather, setWeather] = useState<WeatherNow | null>(peekWeather)

  useEffect(() => {
    let alive = true
    void loadWeather().then((next) => {
      if (alive && next) setWeather(next)
    })
    return () => {
      alive = false
    }
  }, [])

  if (!weather) return null

  const title = weather.city ? `${weather.desc} in ${weather.city}` : weather.desc

  return (
    <span className="weather-dock" title={title}>
      <WeatherIcon id={weather.icon} color={ICON_COLORS[weather.icon] ?? 'var(--plu-highlight)'} />
      <span className="weather-dock__temp">{weather.tempF}°F</span>
      <span className="weather-dock__desc">{weather.desc}</span>
      {weather.windMph > 0 && (
        <span className="weather-dock__wind">
          <svg
            className="weather-dock__wind-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2M9.6 4.6A2 2 0 1 1 11 8H2M12.6 19.4A2 2 0 1 0 14 16H2" />
          </svg>
          {weather.windMph} mph {weather.windDir}
        </span>
      )}
    </span>
  )
}
