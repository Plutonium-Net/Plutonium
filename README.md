# MAPI

Music backend for Plutonium, running on Bun with Fastify. It answers JSON under `/api/music` and proxies audio with Range support for the web player.

## Providers

| Provider | Used for |
| --- | --- |
| NetEase direct (`music.163.com`) | Track search, metadata and album covers |
| NetEase via Meting (`api.qijieya.cn/meting/`) | Playback URL for a NetEase song id |
| Audius (`api.audius.co/v1`) | Track search and playback |
| Deezer (`api.deezer.com`) | Catalog search, charts and albums/artists |
| TIDAL (`openapi.tidal.com/v2`) | Optional catalog search when credentials are set |
| LRCLIB (`lrclib.net/api`) | Plain and line-synced lyrics |

Deezer and TIDAL are catalog sources. For playback of a Deezer or TIDAL track, the server matches the track by artist and title on NetEase or Audius. A Deezer preview is used as the last resort for Deezer tracks.

## Run

```bash
bun install
bun start
```

Bun loads `.env` automatically. Copy `.env.example` to `.env` and fill in what you need. The server listens on `0.0.0.0:2010` by default (`PORT` or `MUSIC_PORT` changes the port).

TIDAL is off until you set `TIDAL_CLIENT_ID` and `TIDAL_CLIENT_SECRET`. Create an app at https://developer.tidal.com/dashboard to get them.

## Scripts

| Script | What it does |
| --- | --- |
| `dev` | `bun --watch src/server.ts` |
| `start` | `bun src/server.ts` |
| `test` | `bun test` |
| `typecheck` | `tsc --noEmit` |

## API

| Route | What it does |
| --- | --- |
| `GET /` | Small status page |
| `GET /health` | Health JSON with configured providers and cache sizes |
| `GET /api/music/search?q=&limit=&source=` | Track search across providers plus Deezer/TIDAL albums and artists. Optional `source` is `netease`, `audius`, `deezer` or `tidal` |
| `GET /api/music/browse` | Deezer chart tracks and albums, topped up to 30 tracks |
| `GET /api/music/stream?id=&source=&title=&artist=&duration=` | Audio stream with Range support (`206`) |
| `GET /api/music/track?...` | Same lookup as `stream`, returns `{ url, source, mimeType }` as JSON |
| `GET /api/music/manifest?...` | Alias of `/track` for older clients |
| `GET /api/music/cache?id=&source=` | `{ cached }`: whether the resolved stream URL is in memory |
| `GET /api/music/art?u=` | Artwork proxy. Public http(s) image hosts only, 8 MiB cap |
| `GET /api/music/lyrics?track=&artist=&album=&duration=` | LRCLIB lyrics, exact match then search |
| `GET /api/music/source` | Configured providers |
| `POST /api/music/ping` | Provider status |

Track objects use `{ id, title, artist, artwork, duration, source, ... }` where `source` is `netease`, `audius`, `deezer` or `tidal`.

## Configuration

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` / `MUSIC_PORT` | `2010` | Listening port |
| `HOST` | `0.0.0.0` | Listening host |
| `METING_BASE` | `https://api.qijieya.cn/meting/` | Meting endpoint for NetEase playback |
| `TIDAL_CLIENT_ID` | unset | TIDAL client id |
| `TIDAL_CLIENT_SECRET` | unset | TIDAL client secret |
| `TIDAL_COUNTRY` | `US` | TIDAL country code |
| `AUDIUS_API_BASE` | `https://api.audius.co/v1` | Audius API base |
| `DEEZER_API_BASE` | `https://api.deezer.com` | Deezer API base |
| `NETEASE_API_BASE` | `https://music.163.com` | NetEase API base |
| `LRCLIB_API_BASE` | `https://lrclib.net/api` | LRCLIB API base |
| `ART_MAX_BYTES` | `8388608` | Largest artwork the proxy will fetch |

## Layout

```
src/
  server.ts            Entry: CORS, routes, health, shutdown
  routes/music.ts      /api/music routes
  providers/           Audius, Deezer, NetEase, TIDAL, LRCLIB and the search merge
  stream.ts            Stream resolution and Range proxy
  art.ts               Safe artwork proxy and memory cache
  cache.ts, util.ts    TTL cache, fetch helpers, matching helpers
```

## Deployment

Run `bun install --production` and start with `bun src/server.ts`. Set `TIDAL_CLIENT_ID` and `TIDAL_CLIENT_SECRET` if TIDAL search is wanted. Put a reverse proxy in front for TLS. The process listens on `0.0.0.0`, allows all origins and has no authentication.

The Plutonium Worker proxies `/music/*` to this server through `MUSIC_ORIGIN`.
