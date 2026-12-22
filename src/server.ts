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
  main { max-width: 760px; margin: 0 auto; }
  h1 { font-size: 28px; margin: 0 0 4px; }
  h2 { font-size: 16px; margin: 28px 0 10px; color: #cfcac0; }
  p { color: #b8b4aa; margin: 0 0 18px; }
  code { background: #1b1917; border-radius: 6px; padding: 2px 6px; color: #f2f0eb; }
  ul { padding-left: 18px; margin: 0; }
  li { margin: 4px 0; }
  .pills { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 8px; }
  .pill { border: 1px solid #2a2622; background: #151412; border-radius: 999px; padding: 4px 11px; font-size: 12px; color: #9a948a; }
  .pill.on { border-color: #3b5a43; color: #b9e2c2; }
  .pill.off { border-color: #5c3630; color: #ffb4a8; }
</style>
</head>
<body>
<main>
  <h1>MAPI</h1>
  <p>Music backend for Plutonium. <span id="state">Checking providers…</span></p>
  <div id="providers" class="pills"></div>
  <h2>Routes</h2>
  <ul>
    <li><code>GET /api/music/search?q=&amp;limit=&amp;source=</code> — tracks, albums and artists. <code>source</code>: netease, audius, deezer, tidal or auto</li>
    <li><code>GET /api/music/browse</code> — chart tracks and albums</li>
    <li><code>GET /api/music/stream?id=&amp;source=&amp;title=&amp;artist=&amp;duration=</code> — audio with Range support</li>
    <li><code>GET /api/music/track?...</code> — resolved stream URL as JSON</li>
    <li><code>GET /api/music/manifest?...</code> — alias of <code>/track</code></li>
    <li><code>GET /api/music/cache?id=&amp;source=</code> — whether the stream URL is cached</li>
    <li><code>GET /api/music/art?u=</code> — artwork proxy</li>
    <li><code>GET /api/music/lyrics?track=&amp;artist=&amp;album=&amp;duration=</code> — lyrics from LRCLIB</li>
    <li><code>GET /api/music/source</code> — configured providers</li>
    <li><code>POST /api/music/ping</code> — provider status</li>
  </ul>
  <h2>State</h2>
  <p>JSON health: <a href="/health" style="color:#f2f0eb">/health</a></p>
</main>
<script>
  fetch('/health').then(function (r) { return r.json(); }).then(function (h) {
    document.getElementById('state').textContent = 'Providers up since ' + Math.round(h.uptime_s / 60) + ' min.';
    var box = document.getElementById('providers');
    Object.keys(h.configured || {}).forEach(function (name) {
      var on = !!h.configured[name];
      var pill = document.createElement('span');
      pill.className = 'pill ' + (on ? 'on' : 'off');
      pill.textContent = name + ': ' + (on ? 'on' : 'off');
      box.appendChild(pill);
    });
  }).catch(function () {
    document.getElementById('state').textContent = 'Health check failed.';
  });
</script>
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
