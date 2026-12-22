import { describe, expect, test } from 'bun:test'
import { parseIsoDuration, pickBest, scoreMatch, titleSimilarity } from './util'

describe('matching helpers', () => {
  test('parses ISO 8601 and numeric durations', () => {
    expect(parseIsoDuration('PT3M42S')).toBe(222)
    expect(parseIsoDuration('PT1H2M3.5S')).toBe(3724)
    expect(parseIsoDuration('PT29.907S')).toBe(30)
    expect(parseIsoDuration(213)).toBe(213)
    expect(parseIsoDuration('nope')).toBeUndefined()
  })

  test('prefers the exact title and artist over a cover', () => {
    const candidates = [
      { title: 'Never Gonna Give You Up (Cover)', artist: 'Someone', duration: 214 },
      { title: 'Never Gonna Give You Up', artist: 'Rick Astley', duration: 214 },
    ]
    const best = pickBest(candidates, {
      title: 'Never Gonna Give You Up',
      artist: 'Rick Astley',
      duration: 214,
    })[0]
    expect(best?.artist).toBe('Rick Astley')
  })

  test('scores a remix lower than the original', () => {
    const wanted = { title: 'Blinding Lights', artist: 'The Weeknd', duration: 200 }
    const original = scoreMatch({ title: 'Blinding Lights', artist: 'The Weeknd', duration: 200 }, wanted)
    const remix = scoreMatch(
      { title: 'Blinding Lights (Remix)', artist: 'The Weeknd', duration: 200 },
      wanted,
    )
    expect(original).toBeGreaterThan(remix)
  })

  test('ignores parenthetical edition text in titles', () => {
    expect(titleSimilarity('Never Gonna Give You Up (Remastered)', 'Never Gonna Give You Up')).toBeGreaterThan(0.7)
    expect(titleSimilarity('Completely Different', 'Never Gonna Give You Up')).toBeLessThan(0.45)
  })
})
