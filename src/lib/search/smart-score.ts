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

function wordList(target: string) {
  return target.split(/[^a-z0-9]+/).filter(Boolean)
}

function atBoundary(target: string, at: number) {
  return at === 0 || /[\s\-_./:]/.test(target[at - 1] ?? '')
}

/* Compares one word with the start of a word, so half-typed and misspelled
   queries still find it. "settngs" finds "settings". */
function fuzzyWord(word: string, query: string, max: number) {
  if (word.length < 3 || query.length < 2) return 0
  let best = 0

  for (const length of [query.length - 1, query.length, query.length + 1]) {
    if (length < 2 || length > word.length) continue
    const distance = editDistance(word.slice(0, length), query, max)
    if (distance <= max) best = Math.max(best, distance === 0 ? 60 : distance === 1 ? 52 : 40)
  }

  const whole = editDistance(word, query, max)
  if (whole <= max) best = Math.max(best, whole === 0 ? 66 : whole === 1 ? 56 : 44)

  return best
}

export function fuzzyScore(target: string, query: string) {
  if (query.length < 2 || query.length > 48) return 0
  const max = query.length >= 8 ? 2 : 1
  let best = 0
  for (const word of wordList(target)) best = Math.max(best, fuzzyWord(word, query, max))
  return best
}

/* Scores how one word of the query matches a field. Higher is better. */
function bestTokenScore(target: string, token: string, allowFuzzy: boolean) {
  if (!token) return 0
  if (target === token) return 120
  const words = wordList(target)
  if (words.includes(token)) return 110
  if (target.startsWith(token)) return 98

  for (const word of words) {
    if (word.startsWith(token)) {
      const gap = Math.min(word.length - token.length, 6)
      return 94 - gap * 1.5
    }
  }

  const at = target.indexOf(token)
  if (at >= 0) return atBoundary(target, at) ? 84 : 66

  if (token.length >= 2 && words.length > 1) {
    const initials = words.map((word) => word[0]).join('')
    if (initials.startsWith(token)) return 78
  }

  if (allowFuzzy && token.length >= 2) {
    const max = token.length >= 8 ? 2 : 1
    let best = 0
    for (const word of words) best = Math.max(best, fuzzyWord(word, token, max))
    return best
  }

  return 0
}

/* Scores how well one text field matches the query. Higher is better. */
export function matchScore(text: string, query: string, allowFuzzy = true) {
  const target = normalize(text)
  const needle = normalize(query)
  if (!target || !needle) return 0
  if (target === needle) return 130
  if (target.startsWith(needle)) return 108

  const at = target.indexOf(needle)
  if (at >= 0) return atBoundary(target, at) ? 92 : 74

  const tokens = needle.split(' ').filter(Boolean)
  if (tokens.length > 1) {
    const scores = tokens.map((token) => bestTokenScore(target, token, allowFuzzy))
    if (scores.every((score) => score > 0)) {
      const average = scores.reduce((sum, score) => sum + score, 0) / scores.length
      const lowest = Math.min(...scores)
      const tightness = Math.min(1, needle.length / target.length) * 10
      return Math.min(88, average * 0.72 + lowest * 0.16 + tightness)
    }
    return allowFuzzy ? fuzzyScore(target, needle) : 0
  }

  for (const token of tokens) {
    const score = bestTokenScore(target, token, allowFuzzy)
    if (score) return score
  }

  return allowFuzzy ? fuzzyScore(target, needle) : 0
}

/* Finds the parts of a label that match the query, for highlighting. */
export function matchSpans(text: string, query: string): Array<[number, number]> {
  const needle = normalize(query)
  if (!text || !needle) return []
  const lower = text.toLowerCase()
  const ranges: Array<[number, number]> = []

  const whole = lower.indexOf(needle)
  if (whole >= 0) {
    ranges.push([whole, whole + needle.length])
  } else {
    for (const token of needle.split(' ').filter(Boolean)) {
      const found = lower.indexOf(token)
      if (found >= 0) ranges.push([found, found + token.length])
    }
  }

  ranges.sort((a, b) => a[0] - b[0])
  return ranges.filter((range, index) => index === 0 || range[0] >= ranges[index - 1][1])
}
