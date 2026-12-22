import Fastify from 'fastify'
import cors from '@fastify/cors'
import { artCacheSize } from './art'
import { tidalConfigured } from './providers/tidal'
import { musicRoutes } from './routes/music'
import { streamCacheSize } from './stream'

const fastify = Fastify({ logger: { level: process.env.LOG_LEVEL || 'warn' } })

const statusPage = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MAPI</title>
<style>
  body { background: #0c0b0a; color: #f2f0eb; font: 15px/1.6 system-ui, sans-serif; margin: 0; padding: 48px 24px; }
  main { max-width: 720px; margin: 0 auto; }
  h1 { font-size: 28px; margin: 0 0 4px; }
  p { color: #b8b4aa; margin: 0 0 24px; }
  code { background: #1b1917; border-radius: 6px; padding: 2px 6px; color: #f2f0eb; }
  li { margin: 4px 0; }
</style>
</head>
<body>
<main>
  <h1>MAPI</h1>
  <p>Music backend is running. See <a href="/health" style="color:#f2f0eb">/health</a> for live state.</p>
  <ul>
    <li><code>GET /api/music/search?q=</code></li>
    <li><code>GET /api/music/browse</code></li>
    <li><code>GET /api/music/stream?id=&amp;source=</code></li>
    <li><code>GET /api/music/cache?id=&amp;source=</code></li>
    <li><code>GET /api/music/art?u=</code></li>
    <li><code>GET /api/music/lyrics?track=&amp;artist=</code></li>
  </ul>
</main>
</body>
</html>`

async function main() {
  await fastify.register(cors, {
    origin: true,
    methods: ['GET', 'HEAD', 'POST', 'OPTIONS'],
    exposedHeaders: ['Content-Length', 'Content-Range', 'Accept-Ranges'],
  })
  await fastify.register(musicRoutes)

  fastify.get('/', async (_req, reply) => {
    reply.type('text/html; charset=utf-8').header('cache-control', 'public, max-age=300')
    return statusPage
  })

  fastify.get('/health', async () => ({
    status: 'ok',
    service: 'music',
    time: new Date().toISOString(),
    uptime_s: Math.round(process.uptime()),
    configured: {
      netease: true,
      meting: true,
      audius: true,
      deezer: true,
      tidal: tidalConfigured(),
      lyrics: true,
    },
    caches: {
      artworkEntries: artCacheSize(),
      resolvedStreams: streamCacheSize(),
    },
  }))

  fastify.get('/favicon.ico', async (_req, reply) => reply.code(204).send())

  fastify.setNotFoundHandler((req, reply) => {
    reply.code(404).send({ error: `${req.url} was not found on this server.` })
  })

  const shutdown = async (signal: string) => {
    console.log(`MAPI received ${signal}, shutting down`)
    try {
      await fastify.close()
      process.exit(0)
    } catch {
      process.exit(1)
    }
  }
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
  process.on('SIGINT', () => void shutdown('SIGINT'))

  const port = Number(process.env.PORT) || Number(process.env.MUSIC_PORT) || 2010
  const host = process.env.HOST || '0.0.0.0'
  try {
    await fastify.listen({ port, host })
    console.log(`MAPI listening on http://localhost:${port}`)
    console.log(
      tidalConfigured()
        ? 'TIDAL: configured'
        : 'TIDAL: not configured (optional; set TIDAL_CLIENT_ID and TIDAL_CLIENT_SECRET)',
    )
  } catch (err) {
    fastify.log.error(err)
    process.exit(1)
  }
}

void main()
