/**
 * Seasonal color themes. The theme follows the local calendar month:
 * October is Halloween, November is Thanksgiving, December is Christmas and
 * January is Winter. Other months have no seasonal theme. The theme id drives
 * the edge glow and search bar accent in `src/seasonal-theme.css`.
 */

export type SeasonalThemeId = 'halloween' | 'thanksgiving' | 'christmas' | 'winter'

export type SeasonalTheme = {
  id: SeasonalThemeId
  label: string
}

const THEMES: Record<number, SeasonalTheme> = {
  0: { id: 'winter', label: 'Winter' },
  9: { id: 'halloween', label: 'Halloween' },
  10: { id: 'thanksgiving', label: 'Thanksgiving' },
  11: { id: 'christmas', label: 'Christmas' },
}

const BY_ID: Record<SeasonalThemeId, SeasonalTheme> = {
  halloween: { id: 'halloween', label: 'Halloween' },
  thanksgiving: { id: 'thanksgiving', label: 'Thanksgiving' },
  christmas: { id: 'christmas', label: 'Christmas' },
  winter: { id: 'winter', label: 'Winter' },
}

/** localStorage key for previewing one theme outside its month. */
export const THEME_PREVIEW_KEY = 'plu_home_theme'

/**
 * Returns the theme for this month, or null outside the seasonal months.
 * A ?theme=<id> query param wins over the localStorage preview override, so
 * two frames on the same origin can show different themes.
 */
export function getSeasonalTheme(date: Date = new Date()): SeasonalTheme | null {
  try {
    const param = new URLSearchParams(window.location.search).get('theme')
    if (param && param in BY_ID) return BY_ID[param as SeasonalThemeId]
  } catch {
    // No URL access; try the preview key below.
  }
  try {
    const forced = window.localStorage.getItem(THEME_PREVIEW_KEY)
    if (forced && forced in BY_ID) return BY_ID[forced as SeasonalThemeId]
  } catch {
    // Storage can be blocked; fall back to the month.
  }
  return THEMES[date.getMonth()] ?? null
}
