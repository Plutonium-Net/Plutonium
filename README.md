# MAPI

A music backend in Fastify, running on Bun. It answers JSON on a small set of routes under `/api/music`, plus ranged audio for the player. Catalogue data (search, albums, artists, artwork) comes from Tidal. Audio comes from YouTube Music through yt-dlp, downloaded once per track and then served from disk.

There is no bundled client UI. The root serves a small status page, and clients point at the routes below.

## Requirements

- Bun 1.3 or newer
- yt-dlp, installed on the machine and kept current (`yt-dlp -U`)
- Optional: a Stelena service with its private pChat file channel so encrypted artwork and audio outlive the disk cache

Tidal search works without an account. Playback needs `YTM_BASE` and a working yt-dlp; without them every stream answers `502`.

## Run it

```bash
bun install
YTM_BASE=https://music.youtube.com bun start
```

Bun also loads a `.env` file from the project root, which is the place for `YTM_BASE`, `YT_DLP_PATH` and the rest of the variables below. The server prints its address at boot, normally `http://localhost:2010`, and listens on all interfaces.

If yt-dlp is not in `/usr/local/bin` or `/usr/bin`, set `YT_DLP_PATH` to the binary. `PATH` is not searched.

## Scripts

| Script | What it does |
| --- | --- |
| `dev` | `bun --watch index.ts` |
| `start` | `bun index.ts` |
| `test` | `bun test` |
| `typecheck` | `tsc --noEmit` |

## API

Every route returns JSON unless noted. Errors carry `{ "error": "..." }` and the matching status, and anything unmatched gets a `404` in the same shape.

| Route | What it does |
| --- | --- |
| `GET /` | The status page in HTML |
| `GET /test` | Quick cookie test page: paste a YouTube cookie source, save it, and test yt-dlp |
| `GET /test/source` | Source test page: enter a base URL and try to load the Rickroll stream through it |
| `POST /api/music/source-host/test` | Take a MAPI or proxy base URL, fetch the first bytes of `/api/music/stream?id=dQw4w9WgXcQ&source=ytm` through it, and report status, type and size |
| `GET /api/music/cookies` | Saved cookie file state, cookie count, yt-dlp path and `YTM_BASE` |
| `POST /api/music/cookies` | Save a pasted cookie source (Cookie header, Netscape cookies.txt or JSON export) |
| `DELETE /api/music/cookies` | Remove the saved cookie file |
| `POST /api/music/cookies/test` | Save an optional `source` and run yt-dlp against `target`; set `download` to fetch the audio and return a `downloadUrl` |
| `GET /api/music/cookies/test/file/:token` | Download the audio kept from a download test (expires after 10 minutes) |
| `GET /health` | Health check: `{ "status": "ok", "service": "music", "time": "...", "uptime_s": 0, ... }` with memory, the sources that are configured and the stream and cache counters |
| `GET /favicon.png` | The white Plutonium icon |
| `GET /api/music/search` | Tracks from the active source, plus Tidal albums and artists. `q` is the query, `limit` defaults to `30`, `source` forces `ytm`, `lyra`, `lyra.zip` or `tidal`. Cached for two minutes |
| `GET /api/music/stream` | Audio as `206` with `content-range`, which is what a `<audio>` element needs to seek. Takes `id`, and optionally `source`, `title`, `artist`, `duration`, `isrc`, `quality` |
| `GET /api/music/track` | The same lookup as `stream` without the bytes: the resolved URL, MIME type and length as JSON |
| `GET /api/music/manifest` | The same result again, kept for older clients that asked for DASH manifests |
| `GET /api/music/browse` | Home rows and an album feed, cached for ten minutes when every row resolved. Takes optional `source`; `lyra` or `lyra.zip` uses Lyra's home feed |
| `GET /api/music/album/:id` | One Tidal album and its tracks. Falls back to a mirror when `api.tidal.com` fails |
| `GET /api/music/album/:id/similar` | Related albums |
| `GET /api/music/artist/:id` | One Tidal artist with their releases |
| `GET /api/music/artist/:id/similar` | Related artists |
| `GET /api/music/lookup/album` | Tidal album id from `artist` and `title`. Used when a track came from YouTube Music and carries no album id |
| `GET /api/music/lookup/artist` | Tidal artist id from `name` |
| `GET /api/music/art` | Artwork proxy, `u` is the upstream image URL. Only allowlisted hosts are fetched. 300 requests a minute |
| `GET /api/music/ytm/audio/:id` | The cached audio file for an 11 character YouTube video id, with range support |
| `GET /api/music/lyra/audio/:id` | The cached M4A assembled from Lyra's HLS playlist for a Lyra track id, with range support |
| `GET /api/music/cache` | Whether a track is cached on disk or in Stelena; takes `id` and optionally `source`, `title`, `artist`, `duration` |
| `GET /api/music/source` | The active source, measured latencies, and whether Tidal, YouTube Music, Lyra and the Stelena cache are configured |
| `POST /api/music/ping` | Re-measures both sources and returns the latencies |

Track ids are source specific. A YouTube Music id is the 11 character video id; a Tidal id is the numeric track id; a Lyra id is the numeric SoundCloud track id Lyra returns.

## Sources

Tidal answers search, albums, artists and artwork, and works out of the box. The default client credentials are built in; override them if they stop working. When `api.tidal.com` refuses, album and artist pages retry against the mirrors in `config/music-sources.json`.

YouTube Music is an audio source. Search goes to the innertube endpoint of whatever `YTM_BASE` names, restricted to songs. Playback runs yt-dlp once per track, pinned to one player client at a time, and falls back through the client list until a run produces a file.

Lyra (`https://lyra.zip`) is a search and audio source. MAPI calls its `/api/music` routes and maps Lyra's tracks and home shelves to Plutonium's client shape. Lyra serves audio as an HLS playlist, so MAPI joins the init and media segments into one cached M4A and serves that with range support. Use `source=lyra` or `source=lyra.zip` on a request; `LYRA_BASE` can point at a mirror.

If YouTube answers your server with bot checks, set `YTM_INVIDIOUS_INSTANCE` to route downloads through an Invidious host instead. Search falls back to that instance too when `YTM_BASE` refuses.

The server pings both sources in the background and prefers the faster one; `source` on a request overrides the choice for that request.

## Configuration

Everything is read from the environment. Values in brackets are defaults.

| Variable | What it does |
| --- | --- |
| `PORT` | Listening port, takes precedence when a host assigns one |
| `MUSIC_PORT` | Listening port when `PORT` is unset [2010] |
| `YTM_BASE` | Origin to search and download from, no trailing path, for example `https://music.youtube.com`. Unset switches the audio source off |
| `YTM_COOKIE_FILE` | Netscape cookie file for yt-dlp and innertube, saved by the `/test` page [yt-cookies.txt in the project root] |
| `YTM_COOKIES_B64` | Base64 of a cookie source, decoded into the cookie file at boot. Use this on hosts with an ephemeral disk such as Render [unset] |
| `YT_DLP_PATH` | Path to the yt-dlp binary. Set it when yt-dlp is not at one of the two default paths, since `PATH` is not searched [checks /usr/local/bin/yt-dlp, then /usr/bin/yt-dlp] |
| `YTM_INVIDIOUS_INSTANCE` | Host that downloads go through instead of YouTube [unset] |
| `YTM_MAX_CONCURRENT_DOWNLOADS` | Cap on parallel yt-dlp runs, each one a Python process [1] |
| `YTM_PARK_MS` | How long to stop trying after a run of bot checks or 403s [300000] |
| `YTM_PLAYER_CLIENTS` | Player clients to try, comma separated, in order [web, default, web_embedded, tv_embedded, web_safari, mweb, ios] |
| `YTM_SEARCH_TIMEOUT_MS` | Innertube search timeout [6000] |
| `YTM_DOWNLOAD_TIMEOUT_MS` | Cap on one download before the stream request loses the race [90000] |
| `YTM_CACHE_DIR` | Where downloaded audio is kept [data/ytm-cache] |
| `YTM_CACHE_MAX_GB` | Disk ceiling for that directory [8] |
| `ART_CACHE_DIR` | Where artwork is kept [data/art-cache] |
| `ART_CACHE_MAX_GB` | Disk ceiling for artwork [5 with the Stelena cache, 20 without] |
| `ART_MAX_BYTES` | Largest image the proxy will cache [5 MiB] |
| `ART_FETCH_TIMEOUT_MS` | Artwork fetch timeout [8000] |
| `STELENA_BASE` | Base URL of the Stelena service, no trailing path. The base URL, API key and store key are all needed or the store is off |
| `STELENA_API_KEY` | Service key, the same value as `PCHAT_FILES_API_KEY` on Stelena [falls back to `PCHAT_FILES_API_KEY`] |
| `STELENA_STORE_KEY` | Base64 or hex 32 byte key for AES-256-GCM. Keep it stable across restarts or old cached files cannot be read |
| `STELENA_STORE_CHUNK_BYTES` | Largest upload chunk in bytes. Keep it under Stelena's 10 MB file limit [8388608] |
| `STELENA_STORE_MAX_BYTES` | Largest file copied to Stelena. Larger tracks stay on local disk only [26214400] |
| `TIDAL_CLIENT_ID` | Override the built in Tidal client id |
| `TIDAL_CLIENT_SECRET` | Override the built in Tidal secret |
| `TIDAL_COUNTRY` | Market for Tidal requests [US] |
| `TIDAL_TIMEOUT_MS` | Tidal request timeout [8000] |
| `TIDAL_PROXY` | Region proxy in front of `api.tidal.com` [unset] |
| `LYRA_BASE` | Lyra origin for search, home and playback [https://lyra.zip] |
| `LYRA_TIMEOUT_MS` | Timeout for each Lyra request [15000] |
| `LYRA_CACHE_DIR` | Where assembled Lyra M4A files are kept [data/lyra-cache] |
| `LYRA_CACHE_MAX_GB` | Disk ceiling for that directory [4] |
| `MUSIC_API_BASES` | Comma separated mirrors replacing the list in `config/music-sources.json` |

## Caching

Three disk caches sit under `data/`: artwork, downloaded YouTube Music audio and assembled Lyra audio. Both start empty, fill on use, and a sweep every six hours deletes the least recently read files until each directory is under its cap.

With the Stelena cache configured, Stelena keeps encrypted copies in its private pChat Discord channel and the disk holds the hot copies. A miss asks Stelena for the key before going back to the provider. Without it, an evicted cover or track is fetched again from the provider, which rate limits.

The server encrypts each file with AES-256-GCM before upload. It splits the bytes into chunks below Stelena's 10 MB file limit and sends each chunk to `POST /pchat/files` with a hashed cache key, an upload id, the part number and the content type. Stelena stores each chunk as a Discord attachment and names the file from that metadata. On a cold start the server asks `GET /pchat/files/lookup?key=` for the newest complete upload, pulls the parts from `GET /pchat/files/:id`, decrypts them and writes the file to local disk. A file larger than `STELENA_STORE_MAX_BYTES` is not uploaded.

Tracks are written under a temporary name and renamed into place, so a half finished download is never served.

## Project layout

```
config/       Mirrors used when api.tidal.com fails
lib/          Providers, caches, ranged proxy, Stelena store and the source breaker
routes/       Fastify routes under /api/music
index.ts      Server entry: CORS, rate limit, routes, boot
```

## Deployment

1. `bun install --production`.
2. Set `YTM_BASE`, `YT_DLP_PATH` if yt-dlp is outside the two default paths, and `PORT` if the host assigns one.
3. Mount a volume at `data/`, or point `ART_CACHE_DIR` and `YTM_CACHE_DIR` at one. Without a writable cache every play downloads the track again. On hosts with an ephemeral disk, set `STELENA_BASE`, `STELENA_API_KEY` and `STELENA_STORE_KEY` here, and set `PCHAT_FILES_API_KEY` to the same key on Stelena, to keep copies in Stelena's private pChat channel.
4. Put a reverse proxy in front for TLS and timeouts. The process listens on `0.0.0.0`, CORS allows every origin, and there is no authentication, so a reverse proxy is also what keeps the port off the open internet.

One thing to know before you deploy: the process does not trap `SIGTERM`, so a stop cuts open streams instead of draining them. `/health` is the cheapest check that the process is up and answering.

## Tests

```bash
bun test
bun run typecheck
```

The suite covers the providers, the caches, the ranged proxy and the routes. Two tests fail on Windows: the cache sweep shells out to Unix `find -printf -delete` and `du`, and NTFS does not advance access times, while the Invidious test writes a shebang script as its fake yt-dlp, which Windows will not execute.

## Credits

- hvtrs/x8r, the original server this is built on
- Claude Code, for work on the codebase
- Buffy (Codebuff), for the API-only structure and this README
