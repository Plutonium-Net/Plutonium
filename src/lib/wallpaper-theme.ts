/* Wallpaper colour theme generator (browser).
   Port of scripts/wallpaper-theme.py / wallpaper-engine-clone/theme.js:
   sample pixels -> OKLab -> weighted k-means++ clusters -> pick seeds ->
   build the full Plutonium token set with OKLCH tone mapping, gamut
   clamping and WCAG contrast repair. */

export type GeneratedTheme = {
  name: string
  sub: string
  swatches: [string, string, string, string, string]
  tokens: Record<string, string>
  contrast: { min: number; passed: boolean }
}

export const THEME_TOKEN_KEYS = [
  'bg', 'surface-lowest', 'surface-low', 'surface', 'surface-container', 'surface-high', 'surface-highest',
  'on-surface', 'on-surface-variant', 'outline', 'outline-variant',
  'primary', 'on-primary', 'primary-container', 'on-primary-container',
  'secondary', 'on-secondary', 'secondary-container', 'on-secondary-container',
  'tertiary', 'on-tertiary', 'tertiary-container', 'on-tertiary-container',
  'error', 'on-error', 'error-container', 'on-error-container',
  'scrim',
] as const

function clamp(value: number, low = 0, high = 1) {
  return value < low ? low : value > high ? high : value
}

/* ------------------------------------------------------------ colour math */

function hexToRgb(hex: string): [number, number, number] {
  let value = String(hex).trim().replace(/^#/, '')
  if (value.length === 3) value = value.split('').map((c) => c + c).join('')
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)]
}
function rgbToHex(rgb: number[]) {
  const part = rgb.map((v) => {
    const n = Math.round(clamp(v / 255) * 255)
    return (n < 16 ? '0' : '') + n.toString(16)
  })
  return '#' + part.join('')
}
function srgbToLinear(c: number) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}
function linearToSrgb(c: number) {
  c = clamp(c)
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
}
function rgbToLinear(r: number, g: number, b: number): [number, number, number] {
  return [srgbToLinear(r / 255), srgbToLinear(g / 255), srgbToLinear(b / 255)]
}
function rgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const [lr, lg, lb] = rgbToLinear(r, g, b)
  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb
  const l_ = Math.cbrt(l), m_ = Math.cbrt(m), s_ = Math.cbrt(s)
  return [
    0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_,
  ]
}
function oklabToLinear(L: number, a: number, b: number): [number, number, number] {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b
  const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ]
}
function oklabToRgb(L: number, a: number, b: number): [number, number, number] {
  const lin = oklabToLinear(L, a, b)
  return [linearToSrgb(lin[0]) * 255, linearToSrgb(lin[1]) * 255, linearToSrgb(lin[2]) * 255]
}
function oklabToHex(L: number, a: number, b: number) {
  return rgbToHex(oklabToRgb(L, a, b))
}
function oklchToOklab(L: number, C: number, H: number): [number, number, number] {
  const rad = (H * Math.PI) / 180
  return [L, C * Math.cos(rad), C * Math.sin(rad)]
}
function inGamut(rgb: number[]) {
  const eps = 1e-4
  return rgb.every((c) => c >= -eps && c <= 1 + eps)
}
function oklchToHex(L: number, C: number, H: number) {
  C = Math.max(0, C)
  L = clamp(L, 0, 1)
  let lab = oklchToOklab(L, C, H)
  const rgb = oklabToLinear(lab[0], lab[1], lab[2])
  if (!inGamut(rgb)) {
    let low = 0, high = C
    for (let i = 0; i < 28; i += 1) {
      const mid = (low + high) / 2
      const test = oklchToOklab(L, mid, H)
      if (inGamut(oklabToLinear(test[0], test[1], test[2]))) low = mid
      else high = mid
    }
    C = low
    lab = oklchToOklab(L, C, H)
  }
  return oklabToHex(lab[0], lab[1], lab[2])
}
function oklchFromHex(value: string): [number, number, number] {
  const rgb = hexToRgb(value)
  const lab = rgbToOklab(rgb[0], rgb[1], rgb[2])
  return [lab[0], Math.hypot(lab[1], lab[2]), ((Math.atan2(lab[2], lab[1]) * 180) / Math.PI + 360) % 360]
}
function relLuminance(value: string) {
  const rgb = hexToRgb(value)
  const lin = rgbToLinear(rgb[0], rgb[1], rgb[2])
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
}
function contrastRatio(fg: string, bg: string) {
  const a = relLuminance(fg), b = relLuminance(bg)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}
function ensureContrast(fg: string, bg: string, target: number, lighten: boolean) {
  const ratio = contrastRatio(fg, bg)
  if (ratio >= target) return fg
  const [L, C, H] = oklchFromHex(fg)
  let low = lighten ? L : 0
  let high = lighten ? 1 : L
  let best = fg
  for (let i = 0; i < 24; i += 1) {
    const mid = (low + high) / 2
    const candidate = oklchToHex(mid, C, H)
    if (contrastRatio(candidate, bg) >= target) {
      best = candidate
      if (lighten) high = mid
      else low = mid
    } else if (lighten) low = mid
    else high = mid
  }
  return best
}
function hueDistance(a: number, b: number) {
  const d = Math.abs(a - b) % 360
  return Math.min(d, 360 - d)
}
function circularMean(entries: Array<[number, number]>) {
  let x = 0, y = 0
  entries.forEach(([h, w]) => {
    x += w * Math.cos((h * Math.PI) / 180)
    y += w * Math.sin((h * Math.PI) / 180)
  })
  if (Math.abs(x) < 1e-9 && Math.abs(y) < 1e-9) return 0
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}

const HUE_NAMES: Array<[number, string]> = [
  [12, 'Crimson'], [28, 'Red'], [50, 'Orange'], [70, 'Gold'], [95, 'Lime'],
  [125, 'Green'], [150, 'Mint'], [175, 'Teal'], [200, 'Cyan'], [230, 'Azure'],
  [260, 'Blue'], [290, 'Indigo'], [320, 'Violet'], [345, 'Rose'], [360, 'Crimson'],
]
function hueName(hue: number) {
  hue = ((hue % 360) + 360) % 360
  let best = HUE_NAMES[0]
  HUE_NAMES.forEach((pair) => {
    if (hueDistance(pair[0], hue) < hueDistance(best[0], hue)) best = pair
  })
  return best[1]
}

/* ------------------------------------------------------------- sampling */

function samplePixels(image: HTMLImageElement | HTMLCanvasElement) {
  const srcW = image instanceof HTMLImageElement ? image.naturalWidth || image.width : image.width
  const srcH = image instanceof HTMLImageElement ? image.naturalHeight || image.height : image.height
  const scale = Math.min(1, 180 / Math.max(srcW, srcH))
  const width = Math.max(1, Math.round(srcW * scale))
  const height = Math.max(1, Math.round(srcH * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas is not available')
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(image, 0, 0, width, height)
  const data = ctx.getImageData(0, 0, width, height).data
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 9000)))
  const samples: Array<[number, number, number, number]> = []
  for (let y = 0; y < height; y += step) {
    const ny = (y + 0.5) / height
    for (let x = 0; x < width; x += step) {
      const nx = (x + 0.5) / width
      const i = (y * width + x) * 4
      const lab = rgbToOklab(data[i], data[i + 1], data[i + 2])
      const dist2 = (nx - 0.5) * (nx - 0.5) + (ny - 0.5) * (ny - 0.5)
      const centre = 1 + 0.55 * Math.exp(-dist2 / (2 * 0.34 * 0.34))
      samples.push([lab[0], lab[1], lab[2], centre])
    }
  }
  return samples
}

function makeRng(text: string) {
  let h = 1779033703 ^ text.length
  for (let i = 0; i < text.length; i += 1) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  h = (h ^ (h >>> 16)) >>> 0
  let a = h
  return function rng() {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/* --------------------------------------------------------- k-means++ */

type Cluster = {
  L: number
  a: number
  b: number
  weight: number
  chroma: number
  hue: number
  hex: string
}

function makeCluster(L: number, a: number, b: number, weight: number): Cluster {
  const chroma = Math.hypot(a, b)
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360
  return { L, a, b, weight, chroma, hue, hex: oklabToHex(L, a, b) }
}

function dist3(p: number[], c: { L: number; a: number; b: number }) {
  const dL = p[0] - c.L, da = p[1] - c.a, db = p[2] - c.b
  return dL * dL + da * da + db * db
}

function kmeans(samples: Array<[number, number, number, number]>, rng: () => number, k = 9, iterations = 28): Cluster[] {
  const points = samples.map((s) => [s[0], s[1], s[2]])
  const weights = samples.map((s) => s[3])
  const n = points.length
  if (!n) return []
  const totalW = weights.reduce((sum, w) => sum + w, 0)
  const centres: Array<[number, number, number]> = []
  const firstPick = rng() * totalW
  let acc = 0
  for (let i = 0; i < n; i += 1) {
    acc += weights[i]
    if (acc >= firstPick) { centres.push(points[i].slice() as [number, number, number]); break }
  }
  if (!centres.length) centres.push(points[0].slice() as [number, number, number])
  while (centres.length < k) {
    const distances = points.map((p) => {
      let best = Infinity
      centres.forEach((c) => { const d = dist3(p, { L: c[0], a: c[1], b: c[2] }); if (d < best) best = d })
      return best
    })
    let total = 0
    for (let i = 0; i < n; i += 1) total += distances[i] * weights[i]
    if (total <= 1e-12) break
    const pick = rng() * total
    acc = 0
    let picked = false
    for (let i = 0; i < n; i += 1) {
      acc += distances[i] * weights[i]
      if (acc >= pick) { centres.push(points[i].slice() as [number, number, number]); picked = true; break }
    }
    if (!picked) break
  }
  let sums: number[][] = []
  for (let iter = 0; iter < iterations; iter += 1) {
    sums = centres.map(() => [0, 0, 0, 0])
    for (let i = 0; i < n; i += 1) {
      const p = points[i], w = weights[i]
      let bestI = 0, bestD = 1e9
      for (let j = 0; j < centres.length; j += 1) {
        const c = centres[j]
        const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2
        if (d < bestD) { bestI = j; bestD = d }
      }
      sums[bestI][0] += p[0] * w
      sums[bestI][1] += p[1] * w
      sums[bestI][2] += p[2] * w
      sums[bestI][3] += w
    }
    let moved = false
    for (let j = 0; j < sums.length; j += 1) {
      const entry = sums[j]
      if (entry[3] > 1e-9) {
        const cx = entry[0] / entry[3], cy = entry[1] / entry[3], cz = entry[2] / entry[3]
        const c = centres[j]
        if (Math.abs(cx - c[0]) + Math.abs(cy - c[1]) + Math.abs(cz - c[2]) > 1e-5) moved = true
        centres[j] = [cx, cy, cz]
      }
    }
    if (!moved) break
  }
  const raw = centres
    .map((c, j) => ({ c, weight: sums[j][3] / totalW }))
    .filter((entry) => entry.weight > 0)
    .map((entry) => makeCluster(entry.c[0], entry.c[1], entry.c[2], entry.weight))
  raw.sort((a, b) => b.weight - a.weight)
  const merged: Cluster[] = []
  raw.forEach((c) => {
    let done = false
    merged.forEach((m) => {
      if (done) return
      const d = Math.hypot(c.L - m.L, c.a - m.a, c.b - m.b)
      if (d < 0.055) {
        const total = m.weight + c.weight
        if (total > 0) {
          m.L = (m.L * m.weight + c.L * c.weight) / total
          m.a = (m.a * m.weight + c.a * c.weight) / total
          m.b = (m.b * m.weight + c.b * c.weight) / total
          m.weight = total
          m.chroma = Math.hypot(m.a, m.b)
          m.hue = ((Math.atan2(m.b, m.a) * 180) / Math.PI + 360) % 360
          m.hex = oklabToHex(m.L, m.a, m.b)
        }
        done = true
      }
    })
    if (!done) merged.push(makeCluster(c.L, c.a, c.b, c.weight))
  })
  merged.sort((a, b) => b.weight - a.weight)
  return merged
}

/* -------------------------------------------------------------- seeds */

function chooseSeeds(clusters: Cluster[]) {
  const coloured = clusters
    .filter((c) => c.chroma > 0.06 && c.L > 0.15 && c.L < 0.92)
    .map((c) => [c.hue, c.weight * c.chroma] as [number, number])
  const tintH = coloured.length ? circularMean(coloured) : 220

  function primaryScore(c: Cluster) {
    if (c.L < 0.30 || c.L > 0.92 || c.chroma < 0.06) return -1
    const lightnessFit = 1 - Math.abs(c.L - 0.62) / 0.45
    const presence = Math.min(c.weight, 0.32) * 1.8
    return c.chroma * 3.4 + presence + lightnessFit * 0.25
  }
  const primaryCandidates = clusters.slice().sort((a, b) => primaryScore(b) - primaryScore(a))
  const bestPrimary = primaryCandidates.length && primaryScore(primaryCandidates[0]) > 0 ? primaryCandidates[0] : null
  let primaryH: number, primaryC: number, primaryL: number
  if (bestPrimary) {
    primaryH = bestPrimary.hue
    primaryC = clamp(bestPrimary.chroma, 0.10, 0.20)
    primaryL = clamp(bestPrimary.L + 0.05, 0.63, 0.76)
  } else {
    primaryH = tintH
    primaryC = 0.12
    primaryL = 0.70
  }

  function secondaryScore(c: Cluster) {
    if (c === bestPrimary) return -1
    if (c.chroma < 0.02 || c.L < 0.4) return -1
    const near = 1 - hueDistance(c.hue, primaryH) / 180
    const calm = 1 - Math.min(Math.abs(c.chroma - 0.055) / 0.12, 1)
    return c.weight * 2.4 + near * 0.8 + calm * 0.5
  }
  const second = clusters.slice().sort((a, b) => secondaryScore(b) - secondaryScore(a))
  let secondaryH: number, secondaryC: number
  if (second.length && secondaryScore(second[0]) > 0.35) {
    secondaryH = second[0].hue
    secondaryC = clamp(second[0].chroma, 0.028, 0.062)
  } else {
    secondaryH = primaryH
    secondaryC = clamp(primaryC * 0.42, 0.024, 0.055)
  }
  const secondaryL = 0.78

  function tertiaryScore(c: Cluster) {
    if (c.L < 0.42 || c.L > 0.93 || c.chroma < 0.04) return -1
    const dist = hueDistance(c.hue, primaryH)
    if (dist < 45 || dist > 165) return -1
    return c.chroma * 2.2 + Math.min(c.weight, 0.25) * 1.8
  }
  const third = clusters.slice().sort((a, b) => tertiaryScore(b) - tertiaryScore(a))
  let tertiaryH: number, tertiaryC: number
  if (third.length && tertiaryScore(third[0]) > 0) {
    tertiaryH = third[0].hue
    tertiaryC = clamp(third[0].chroma, 0.055, 0.125)
  } else {
    tertiaryH = (primaryH + 150) % 360
    tertiaryC = clamp(primaryC * 0.62, 0.06, 0.12)
  }
  const tertiaryL = 0.80
  return {
    primaryH, primaryC, primaryL, secondaryH, secondaryC, secondaryL,
    tertiaryH, tertiaryC, tertiaryL, tintH,
  }
}

/* -------------------------------------------------------------- tokens */

const CONTRAST_PAIRS: Array<[string, string, number, boolean]> = [
  ['on-surface', 'surface', 7.0, true],
  ['on-surface', 'surface-container', 7.0, true],
  ['on-surface-variant', 'surface', 4.5, true],
  ['on-surface-variant', 'surface-container', 4.5, true],
  ['primary', 'surface', 4.5, true],
  ['primary', 'surface-container', 4.5, true],
  ['secondary', 'surface', 4.5, true],
  ['tertiary', 'surface', 4.5, true],
  ['on-primary', 'primary', 4.5, false],
  ['on-primary-container', 'primary-container', 4.5, true],
  ['on-secondary', 'secondary', 4.5, false],
  ['on-secondary-container', 'secondary-container', 4.5, true],
  ['on-tertiary', 'tertiary', 4.5, false],
  ['on-tertiary-container', 'tertiary-container', 4.5, true],
  ['on-error', 'error', 4.5, false],
  ['on-error-container', 'error-container', 4.5, true],
]

function buildTokens(seeds: ReturnType<typeof chooseSeeds>) {
  const ph = seeds.primaryH, pc = seeds.primaryC
  const sh = seeds.secondaryH, sc = seeds.secondaryC
  const th = seeds.tertiaryH, tc = seeds.tertiaryC
  const tintH = seeds.tintH
  const tint = clamp(pc * 0.065, 0.002, 0.011)
  const tokens: Record<string, string> = {}
  tokens['bg'] = oklchToHex(0.150, tint * 0.9, tintH)
  tokens['surface-lowest'] = oklchToHex(0.138, tint * 0.85, tintH)
  tokens['surface-low'] = oklchToHex(0.186, tint * 0.95, tintH)
  tokens['surface'] = oklchToHex(0.212, tint, tintH)
  tokens['surface-container'] = oklchToHex(0.246, tint * 1.05, tintH)
  tokens['surface-high'] = oklchToHex(0.295, tint * 1.1, tintH)
  tokens['surface-highest'] = oklchToHex(0.340, tint * 1.15, tintH)

  tokens['on-surface'] = oklchToHex(0.915, tint, tintH)
  tokens['on-surface-variant'] = oklchToHex(0.820, tint * 0.8, tintH)
  tokens['outline'] = oklchToHex(0.680, tint * 0.85, tintH)
  tokens['outline-variant'] = oklchToHex(0.450, tint * 0.95, tintH)

  tokens['primary'] = oklchToHex(seeds.primaryL, pc, ph)
  tokens['on-primary'] = oklchToHex(0.215, clamp(pc * 0.42, 0.03, 0.07), ph)
  tokens['primary-container'] = oklchToHex(0.400, pc * 0.80, ph)
  tokens['on-primary-container'] = oklchToHex(0.920, clamp(pc * 0.28, 0.02, 0.05), ph)

  tokens['secondary'] = oklchToHex(seeds.secondaryL, sc, sh)
  tokens['on-secondary'] = oklchToHex(0.275, clamp(sc * 0.55, 0.02, 0.05), sh)
  tokens['secondary-container'] = oklchToHex(0.380, sc * 0.85, sh)
  tokens['on-secondary-container'] = oklchToHex(0.930, clamp(sc * 0.28, 0.015, 0.04), sh)

  tokens['tertiary'] = oklchToHex(seeds.tertiaryL, tc, th)
  tokens['on-tertiary'] = oklchToHex(0.255, clamp(tc * 0.45, 0.025, 0.06), th)
  tokens['tertiary-container'] = oklchToHex(0.400, tc * 0.80, th)
  tokens['on-tertiary-container'] = oklchToHex(0.920, clamp(tc * 0.25, 0.02, 0.04), th)

  tokens['error'] = oklchToHex(0.785, 0.145, 24)
  tokens['on-error'] = oklchToHex(0.255, 0.075, 24)
  tokens['error-container'] = oklchToHex(0.365, 0.135, 24)
  tokens['on-error-container'] = oklchToHex(0.930, 0.045, 24)

  tokens['scrim'] = oklchToHex(0.030, 0, 0)

  CONTRAST_PAIRS.forEach(([fg, bg, target, lighten]) => {
    tokens[fg] = ensureContrast(tokens[fg], tokens[bg], target, lighten)
  })
  return tokens
}

function contrastReport(tokens: Record<string, string>) {
  const pairs: Array<[string, string]> = [
    ['on-surface', 'surface'], ['on-surface', 'surface-container'],
    ['on-surface-variant', 'surface'], ['on-surface-variant', 'surface-container'],
    ['primary', 'surface'], ['primary', 'surface-container'],
    ['secondary', 'surface'], ['tertiary', 'surface'],
    ['on-primary', 'primary'], ['on-primary-container', 'primary-container'],
    ['on-secondary', 'secondary'], ['on-secondary-container', 'secondary-container'],
    ['on-tertiary', 'tertiary'], ['on-tertiary-container', 'tertiary-container'],
    ['on-error', 'error'], ['on-error-container', 'error-container'],
  ]
  let min = 99
  pairs.forEach(([fg, bg]) => { min = Math.min(min, contrastRatio(tokens[fg], tokens[bg])) })
  return { min: Math.round(min * 100) / 100, passed: min >= 4.5 }
}

function themeName(swatches: string[]) {
  const lch = oklchFromHex(swatches[3])
  const family = hueName(lch[2])
  const form = lch[1] > 0.11 ? 'Dusk' : lch[1] > 0.075 ? 'Mist' : 'Glow'
  const surfaceL = oklchFromHex(swatches[0])[0]
  const surfaceWord = surfaceL < 0.075 ? 'obsidian' : surfaceL < 0.11 ? 'deep slate' : 'slate'
  return { name: family + ' ' + form, sub: family.toLowerCase() + ' on ' + surfaceWord }
}

/* --------------------------------------------------------------- public */

export function generateWallpaperTheme(image: HTMLImageElement | HTMLCanvasElement, key: string): GeneratedTheme {
  const samples = samplePixels(image)
  const rng = makeRng(String(key || 'wallpaper'))
  const clusters = kmeans(samples, rng)
  const seeds = chooseSeeds(clusters)
  const tokens = buildTokens(seeds)
  const swatches: [string, string, string, string, string] = [
    tokens['bg'], tokens['surface-container'], tokens['surface-high'], tokens['primary'], tokens['tertiary'],
  ]
  const named = themeName(swatches)
  return {
    name: named.name,
    sub: named.sub,
    swatches,
    tokens,
    contrast: contrastReport(tokens),
  }
}

export async function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function generateThemeFromBlob(blob: Blob, key: string): Promise<GeneratedTheme> {
  const image = await loadImageFromBlob(blob)
  return generateWallpaperTheme(image, key)
}
