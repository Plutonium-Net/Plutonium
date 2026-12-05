# RAPI: Plutonium radio API

One HTTP surface for four free, presenter-free music sources. No keys, no database,
no framework, no dependencies.

| Provider | What it is | Licence |
| --- | --- | --- |
| **181.FM** | 40+ automated genre channels, direct MP3 | Station IDs and occasional ads |
| **Radio Paradise** | Curated, listener-supported, no ads, no announcers, now-playing API with cover art | Free to play; contact them for public/business use |
| **FIP** | Radio France's ad-free genre webradios (rock, jazz, electro, groove, metal, pop) | Public streams; occasional short French station IDs |
| **Radio Browser** | Public-domain directory, used for the lofi shelf | Per-station rights vary |

SomaFM is deliberately absent: their terms forbid third-party apps, embedding and
restreaming without explicit permission.

## Run it

```bash
npm start            # node index.js
npm test             # node --test
```

No install step is required: there are no dependencies.

```
PORT=8099
ORIGINS=https://plutoniumnet.work,https://www.plutoniumnet.work,http://localhost:5173
```

## Endpoints

Everything is `GET` and returns JSON unless stated.

| Endpoint | Purpose |
| --- | --- |
| `/art/:file` | Station artwork shipped in `public/art` (JPEG, cached a week) |
| `/v1/channels` | The catalogue. Query: `genre`, `provider`, `q`, `limit` (max 100), `cursor` |
| `/v1/channels/:id` | One channel |
| `/v1/channels/:id/stream` | **Audio bytes**, proxied from the provider (see below) |
| `/v1/channels/:id/now-playing` | Current track; waits up to 6 s for a first reading |
| `/v1/channels/:id/health` | Probe the upstream stream (cached 5 min) |
| `/v1/events?channel=:id` | Server-Sent Events: `now-playing` on every track change |
| `/v1/genres` | Genres with counts |
| `/v1/providers` | Providers with counts and licence notes |
| `/v1/status` | Uptime, directory state, active streams, listeners |
| `/` and `/healthz` | Liveness JSON: `{ ok, service, version, uptimeSeconds, channels }` |

Channel ids are `provider:slug` and are URL-encoded in paths (`rp%3A2`); raw colons
work too.

```json
{
  "id": "rp:2",
  "name": "RockIt!",
  "provider": "radioparadise",
  "providerLabel": "Radio Paradise",
  "genre": "rock",
  "tags": ["curated", "no-ads"],
  "codec": "aac",
  "bitrate": 128,
  "healthy": true,
  "streamUrl": "/v1/channels/rp%3A2/stream",
  "eventsUrl": "/v1/events?channel=rp%3A2"
}
```

Upstream stream URLs are deliberately **not** returned. With the audio proxied, the
provider URL stays server-side and can change without a client release.

## Audio is proxied, not redirected

`/v1/channels/:id/stream` fetches the upstream stream and pipes it to the listener.

- One origin, no CORS, no hotlink/referrer surprises, no mixed content.
- Upstream URLs stay private to the service.
- **The cost is real:** every listener's audio crosses this process. Watch
  `MAX_STREAMS` and your host's monthly bandwidth; a busy instance will hit it before
  it hits CPU.
- The proxy omits `Icy-MetaData` upstream so listeners get clean audio, and aborts the
  upstream request the moment the listener disconnects.

If bandwidth ever becomes the constraint, add a redirect mode behind a config flag:
the route is the only thing that changes.

## Live metadata

The browser cannot read track titles out of a stream. The server can:

- **Radio Paradise**: `api.radioparadise.com/api/now_playing` (no CORS, which is why
  this service exists), polled every 15 s while someone listens.
- **Everyone else**: one ICY reader per *active* channel. It opens the stream with
  `Icy-MetaData: 1`, parses `icy-metaint` blocks and publishes `StreamTitle` to every
  SSE subscriber for that channel. One upstream connection per channel, not per
  listener; closed after `ICY_IDLE_MS` with no listeners.

SSE sends `retry: 5000`, a `now-playing` event on subscribe and on change, and a
`: ping` comment every 20 s to survive proxies.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8099` | Listen port |
| `ORIGINS` | localhost + plutoniumnet.work | Comma-separated CORS allowlist; `*` allows everything |
| `MAX_STREAMS` | `64` | Concurrent proxied audio streams before 503 |
| `MAX_SSE_PER_IP` | `6` | Concurrent event streams per client IP |
| `REQUESTS_PER_MINUTE` | `240` | Per-IP request budget on JSON routes |
| `ICY_IDLE_MS` | `30000` | How long a metadata reader lingers after the last listener |
| `DIRECTORY_REFRESH_MS` | `21600000` | Radio Browser refresh interval (6 h) |
| `DISABLE_DIRECTORY` | none | `1` to skip the directory entirely (tests, offline) |
| `USER_AGENT` | `RAPI/1.0` | Sent to every upstream provider |

## Adding a provider

1. Add `src/providers/<name>.js` exporting a provider record and static channels
   (`{ id, name, provider, genre, url, codec, bitrate, tags }`).
2. Add it to `src/providers/index.js`.
3. If it has a metadata API, add a branch in `src/live.js`; if it is Icecast/Shoutcast,
   the ICY reader already covers it.

Nothing else changes: ids, routes and the SSE stream stay the same.

## Deployment

`render.yaml` describes a free Render Web Service (`npm start`, health check
`/healthz`). Free instances spin down after 15 minutes idle, so the first request
after a quiet spell pays a cold start: keep it warm with a periodic `GET /healthz`
if that matters.

No database, no disk, no secrets. All state is in process memory and rebuilds itself.

## Tests

```bash
npm test
```

Covers id encoding, catalogue filtering and paging, the ICY parser across arbitrary
chunk boundaries, provider normalisation, the SSE hub, and the HTTP surface (404s,
CORS preflight, channel JSON) against a real listening server with the directory
disabled.

## Limits worth stating plainly

- This is radio, not on-demand: there is no mainstream catalogue you can pick tracks
  from at zero cost. These are licensed broadcasts played in place.
- Do not cache or rehost the audio; do not strip station IDs or ads.
- Radio Browser stations are community-submitted, so the directory is curated and
  health-checked, not trusted.
