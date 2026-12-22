import { afterEach, expect, test } from 'bun:test'

process.env.TIDAL_CLIENT_ID = 'test-client'
process.env.TIDAL_CLIENT_SECRET = 'test-secret'
process.env.TIDAL_COUNTRY = 'US'

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

test('TIDAL search parses JSON:API search results', async () => {
  const calls: string[] = []
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    calls.push(url)
    if (url.startsWith('https://auth.tidal.com/v1/oauth2/token')) {
      return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    return new Response(
      JSON.stringify({
        data: [
          {
            id: 's1',
            type: 'searchResults',
            relationships: {
              tracks: { data: [{ id: 't1', type: 'tracks' }, { id: 't2', type: 'tracks' }] },
              albums: { data: [{ id: 'a1', type: 'albums' }] },
              artists: { data: [{ id: 'ar1', type: 'artists' }] },
            },
          },
        ],
        included: [
          {
            id: 't1',
            type: 'tracks',
            attributes: { title: 'Song One', duration: 'PT3M42S', explicit: false, isrc: 'ISRC1' },
            relationships: {
              artists: { data: [{ id: 'ar1', type: 'artists' }] },
              albums: { data: [{ id: 'a1', type: 'albums' }] },
            },
          },
          {
            id: 't2',
            type: 'tracks',
            attributes: { title: 'Song Two', duration: 'PT2M0S' },
            relationships: { artists: { data: [{ id: 'ar1', type: 'artists' }] } },
          },
          {
            id: 'a1',
            type: 'albums',
            attributes: {
              title: 'Album One',
              numberOfItems: 10,
              imageLinks: [
                { href: 'https://resources.tidal.com/images/abc/640x640.jpg', meta: { width: 640 } },
              ],
            },
          },
          { id: 'ar1', type: 'artists', attributes: { name: 'Artist One' } },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/vnd.api+json' } },
    )
  }) as typeof fetch

  const { tidalSearch } = await import('./tidal')
  const result = await tidalSearch('song', 10)

  expect(result.tracks.map((track) => track.title)).toEqual(['Song One', 'Song Two'])
  expect(result.tracks[0]).toMatchObject({
    id: 't1',
    artist: 'Artist One',
    album: 'Album One',
    duration: 222,
    isrc: 'ISRC1',
    source: 'tidal',
    artwork: 'https://resources.tidal.com/images/abc/640x640.jpg',
  })
  expect(result.albums[0]).toMatchObject({ id: 'a1', title: 'Album One', numberOfTracks: 10 })
  expect(result.artists[0]).toMatchObject({ id: 'ar1', name: 'Artist One' })
  expect(calls.some((url) => url.includes('/searchResults') && url.includes('albums.coverArt'))).toBe(true)
})
