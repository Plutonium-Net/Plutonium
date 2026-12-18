import { useEffect, useState } from 'react'
import { getSeasonalTheme, type SeasonalThemeId } from '@/lib/seasonal-theme'

/**
 * Puts the current seasonal theme id on the root element. The CSS in
 * `src/seasonal-theme.css` keys the smart search bar accent on it, and the
 * search bar reads the same id through `useSeasonalThemeId` for its ornaments.
 * Checks again every minute so it rolls over at midnight on the first of the
 * month, and reacts at once to the console preview override.
 */
export function useSeasonalTheme() {
  useEffect(() => {
    const apply = () => {
      const theme = getSeasonalTheme()
      const root = document.documentElement
      if (theme) root.dataset.seasonalTheme = theme.id
      else delete root.dataset.seasonalTheme
    }

    apply()
    const id = window.setInterval(apply, 60_000)
    window.addEventListener('storage', apply)
    window.addEventListener('plu:home-theme', apply)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('storage', apply)
      window.removeEventListener('plu:home-theme', apply)
      delete document.documentElement.dataset.seasonalTheme
    }
  }, [])
}

/** Returns the current seasonal theme id, or null, and updates on changes. */
export function useSeasonalThemeId(): SeasonalThemeId | null {
  const [id, setId] = useState<SeasonalThemeId | null>(() => getSeasonalTheme()?.id ?? null)

  useEffect(() => {
    const apply = () => setId(getSeasonalTheme()?.id ?? null)
    apply()
    const timer = window.setInterval(apply, 60_000)
    window.addEventListener('storage', apply)
    window.addEventListener('plu:home-theme', apply)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('storage', apply)
      window.removeEventListener('plu:home-theme', apply)
    }
  }, [])

  return id
}
