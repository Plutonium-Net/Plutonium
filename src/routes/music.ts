import type { FastifyInstance, FastifyReply } from 'fastify'
import { getArt, parseArtUrl } from '../art'
import { browseAll, searchAll, searchSource } from '../providers'
import { fetchLyrics } from '../providers/lyrics'
import { tidalConfigured } from '../providers/tidal'
import { normaliseSource, proxyAudio, resolveStream, isStreamCached } from '../stream'
import { errMessage, positiveNumber, trimString } from '../util'
import type { Source } from '../types'

type StreamQuery = {
  id?: string
  source?: string
  title?: string
  artist?: string
  duration?: string
  isrc?: string
  quality?: string
}

function fail(reply: FastifyReply, status: number, message: string, detail?: string) {
  return reply.code(status).send(detail ? { error: message, detail } : { error: message })
}

function streamOptions(query: StreamQuery) {
  return {
    id: trimString(query.id, 64),
    source: query.source,
    title: trimString(query.title, 200) || undefined,
    artist: trimString(query.artist, 200) || undefined,
    duration: positiveNumber(query.duration),
  }
}

export async function musicRoutes(fastify: FastifyInstance) {
  fastify.get('/api/music/source', async () => ({
    current: 'auto',
    configured: {
      netease: true,
      meting: true,
      audius: true,
      deezer: true,
      tidal: tidalConfigured(),
      lyrics: true,
    },
    providers: ['netease', 'audius', 'deezer', ...(tidalConfigured() ? ['tidal'] : [])],
  }))

  fastify.post('/api/music/ping', async () => ({
    ok: true,
    time: new Date().toISOString(),
    configured: {
      netease: true,
      audius: true,
      deezer: true,
      tidal: tidalConfigured(),
      lyrics: true,
    },
  }))

  fastify.get('/api/music/search', async (req, reply) => {
    const query = req.query as { q?: string; limit?: string; source?: string }
    const term = trimString(query.q, 200)
    if (!term) return reply.send({ items: [], albums: [], artists: [], source: 'auto' })
    const limit = Math.min(Math.max(parseInt(query.limit ?? '30', 10) || 30, 1), 50)
    const requested = trimString(query.source, 16).toLowerCase()
    try {
      if (requested && requested !== 'auto') {
        if (!['netease', 'audius', 'deezer', 'tidal'].includes(requested)) {
          return fail(reply, 400, 'Unknown source', 'Use netease, audius, deezer, tidal or auto')
        }
        const bundle = await searchSource(term, limit, requested as Source)
        reply.header('cache-control', 'public, max-age=60')
        return reply.send({ items: bundle.tracks, albums: bundle.albums, artists: bundle.artists, source: requested })
      }
      const result = await searchAll(term, limit)
      reply.header('cache-control', 'public, max-age=60')
      return reply.send(result)
    } catch (err) {
      return fail(reply, 502, 'Search failed', errMessage(err))
    }
  })

  fastify.get('/api/music/browse', async (_req, reply) => {
    try {
      const result = await browseAll(30)
      reply.header('cache-control', 'public, max-age=300')
      return reply.send(result)
    } catch (err) {
      return fail(reply, 502, 'Browse failed', errMessage(err))
    }
  })

  fastify.get('/api/music/stream', async (req, reply) => {
    const query = req.query as StreamQuery
    const options = streamOptions(query)
    if (!options.id) return fail(reply, 400, 'Missing required parameter: id')
    try {
      const target = await resolveStream(options)
      return proxyAudio(req, reply, target)
    } catch (err) {
      return fail(reply, 502, 'Stream unavailable', errMessage(err))
    }
  })

  const trackHandler = async (req: { query: unknown }, reply: FastifyReply) => {
    const options = streamOptions(req.query as StreamQuery)
    if (!options.id) return fail(reply, 400, 'Missing required parameter: id')
    try {
      const target = await resolveStream(options)
      reply.header('cache-control', 'no-store')
      reply.header('access-control-allow-origin', '*')
      return reply.send(target)
    } catch (err) {
      return fail(reply, 502, 'Stream unavailable', errMessage(err))
    }
  }
  fastify.get('/api/music/track', trackHandler)
  fastify.get('/api/music/manifest', trackHandler)

  fastify.get('/api/music/cache', async (req, reply) => {
    const query = req.query as StreamQuery
    const id = trimString(query.id, 64)
    if (!id) return fail(reply, 400, 'Missing required parameter: id')
    const source = normaliseSource(query.source, id)
    reply.header('cache-control', 'no-store')
    return reply.send({ cached: isStreamCached(source, id) })
  })

  fastify.get('/api/music/art', async (req, reply) => {
    const { u } = req.query as { u?: string }
    if (!u) return fail(reply, 400, 'Missing required parameter: u')
    if (!parseArtUrl(u)) return fail(reply, 400, 'Artwork URL is not allowed')
    try {
      const art = await getArt(u)
      reply.header('content-type', art.contentType)
      reply.header('content-length', String(art.body.length))
      reply.header('cache-control', 'public, max-age=604800, immutable')
      reply.header('cross-origin-resource-policy', 'cross-origin')
      reply.header('access-control-allow-origin', '*')
      return reply.send(art.body)
    } catch (err) {
      return fail(reply, 502, 'Artwork fetch failed', errMessage(err))
    }
  })

  fastify.get('/api/music/lyrics', async (req, reply) => {
    const query = req.query as {
      track?: string
      title?: string
      artist?: string
      album?: string
      duration?: string
    }
    const track = trimString(query.track || query.title, 200)
    const artist = trimString(query.artist, 200)
    if (!track || !artist) return fail(reply, 400, 'track and artist are required')
    try {
      const result = await fetchLyrics({
        track,
        artist,
        album: trimString(query.album, 200) || undefined,
        duration: positiveNumber(query.duration),
      })
      if (!result) return fail(reply, 404, 'No lyrics found for this track')
      reply.header('cache-control', 'public, max-age=3600')
      return reply.send(result)
    } catch (err) {
      return fail(reply, 502, 'Lyrics lookup failed', errMessage(err))
    }
  })
}
