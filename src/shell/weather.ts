import { useEffect, useState } from 'react'
import { loadWeather, peekWeather, type WeatherIconId, type WeatherNow } from '@/lib/weather'

const WEATHER_ICONS: Record<WeatherIconId, string> = {
  sun: 'sunny',
  partly: 'partly_cloudy_day',
  cloud: 'cloud',
  fog: 'foggy',
  drizzle: 'rainy',
  rain: 'rainy',
  snow: 'weather_snowy',
  thunder: 'thunderstorm',
}

export function weatherIcon(icon: WeatherIconId | undefined) {
  return icon ? (WEATHER_ICONS[icon] ?? 'cloud') : 'cloud'
}

export function useWeather() {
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
  return weather
}
