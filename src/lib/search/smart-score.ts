export function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/* Runs an optimal string alignment distance, with adjacent swaps costing one. */
export function editDistance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1
  if (!a.length) return b.length
  if (!b.length) return a.length

  let prevPrev: number[] | null = null
  let prev = Array.from({ length: b.length + 1 }, (_, index) => index)

  for (let i = 1; i <= a.length; i++) {
    const current = new Array<number>(b.length + 1)
    current[0] = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let best = Math.min(prev[j] + 1, current[j - 1] + 1, prev[j - 1] + cost)
      if (prevPrev && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, prevPrev[j - 2] + 1)
      }
      current[j] = best
    }
    prevPrev = prev
    prev = current
  }

  return prev[b.length] <= max ? prev[b.length] : max + 1
}

export function fuzzyScore(target: string, query: string) {
  if (query.length < 4 || query.length > 48) return 0
  const max = query.length >= 8 ? 2 : 1
  let best = 0

  const whole = editDistance(target, query, max)
  if (whole <= max) best = Math.max(best, whole === 1 ? 46 : 38)

  for (const word of target.split(/[^a-z0-9]+/)) {
    if (word.length < 4) continue
    const distance = editDistance(word, query, max)
    if (distance <= max) best = Math.max(best, distance === 1 ? 48 : 40)
  }

  return best
}

/* Scores how well one text field matches the query. Higher is better. */
export function matchScore(text: string, query: string, allowFuzzy: boolean) {
  const target = normalize(text)
  const needle = normalize(query)
  if (!target || !needle) return 0
  if (target === needle) return 120
  if (target.startsWith(needle)) return 96

  const at = target.indexOf(needle)
  if (at >= 0) {
    const boundary = at === 0 || /[\s\-_./]/.test(target[at - 1] ?? '')
    return boundary ? 80 : 64
  }

  const tokens = needle.split(' ').filter(Boolean)
  if (tokens.length > 1 && tokens.every((token) => target.includes(token))) return 56

  return allowFuzzy ? fuzzyScore(target, needle) : 0
}
