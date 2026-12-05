# RAPI

A single HTTP API for free, presenter-free radio. RAPI collects streams from four providers, normalises them into one catalogue, proxies the audio and reports what is playing.

| Provider | What it is | Licence note |
| --- | --- | --- |
| 181.FM | 10 automated genre channels, direct MP3 | Station IDs and occasional ads |
| Radio Paradise | Curated, listener supported, no ads, now-playing API with cover art | Free to play; contact them for public or business use |
| FIP | Radio France's ad-free genre webradios | Public streams with short French station IDs |
| Radio Browser | Community directory, used for the lofi shelf | Per-station rights vary |

SomaFM is not included on purpose: its terms forbid third-party apps, embedding and restreaming without permission.

RAPI has no dependencies, no database and no keys. Every bit of state is in process memory and rebuilds itself.

## Requirements

- Node.js 20 or newer
- Outbound HTTPS to the providers

## Run it

```bash
npm start     # node index.js
npm test      # node --test
```

There is no install step. The default port is `8099`.

```bash
PORT=8099 \
ORIGINS=https://plutoniumnet.work,http://localhost:5173 \
npm start
```

Configuration is read from the environment. A `.env` file works with Node's own loader:

```bash
node --env-file=.env index.js
```

## Endpoints

Everything is `GET` and returns JSON unless noted.

| Endpoint | Purpose |
| --- | --- |
| `/art/:file` | Station artwork from `public/art`, cached for a week |
| `/v1/channels` | Catalogue; accepts `genre`, `provider`, `q`, `limit` (max 100) and `cursor` |
| `/v1/channels/:id` | One channel |
| `/v1/channels/:id/stream` | Audio bytes, proxied from the provider |
| `/v1/channels/:id/now-playing` | Current track, waits up to 6 seconds for a reading |
| `/v1/channels/:id/health` | Probes the upstream stream, cached for 5 minutes |
| `/v1/events?channel=:id` | Server-sent events, one `now-playing` event per track change |
| `/v1/genres` | Genres with counts |
| `/v1/providers` | Providers with counts and licence notes |
| `/v1/status` | Uptime, directory state, active streams, listeners |
| `/` and `/healthz` | Liveness JSON: `ok`, `service`, `version`, `uptimeSeconds`, `channels` |

Channel ids are `provider:slug` and are URL encoded in paths, for example `rp%3A2`. A raw colon also works.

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

Upstream stream URLs are not returned. Audio is served from this process, so the provider address stays private and can change without a client release.

## Audio is proxied, not redirected

`/v1/channels/:id/stream` fetches the upstream stream and pipes it to the listener.

- One origin, so no CORS, hotlink or mixed-content problems in the player.
- Provider URLs are never exposed to clients.
- Every listener's audio crosses this process. Bandwidth is the limit that matters, not CPU.
- The proxy omits `Icy-MetaData` upstream so listeners get clean audio, and aborts the upstream request when the listener disconnects.

If bandwidth becomes the constraint, a redirect mode can be added behind a flag without changing the route.

## Live metadata

A browser cannot read track titles out of an audio stream, so the server does it.

- Radio Paradise: polls its now-playing API every 15 seconds while someone listens.
- The rest: one ICY reader per active channel. It opens the stream with `Icy-MetaData: 1`, parses `icy-metaint` blocks and publishes `StreamTitle` to every subscriber. One upstream connection per channel, not per listener, closed after `ICY_IDLE_MS` with no listeners.

The event stream sends `retry: 5000`, a `now-playing` event on subscribe when a reading is already cached, an event for each metadata block or Radio Paradise poll (the same title repeats while a track plays), and a ping comment every 20 seconds so proxies keep the connection open.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8099` | Listen port |
| `ORIGINS` | localhost and 127.0.0.1 on port 5173, plutoniumnet.work and www.plutoniumnet.work | Comma separated CORS allowlist; `*` allows everything |
| `MAX_STREAMS` | `64` | Concurrent proxied streams before `503` |
| `MAX_SSE_PER_IP` | `6` | Concurrent event streams per client IP |
| `REQUESTS_PER_MINUTE` | `240` | Per-IP request budget on JSON routes |
| `ICY_IDLE_MS` | `30000` | How long a metadata reader stays open after the last listener |
| `DIRECTORY_REFRESH_MS` | `21600000` | Radio Browser refresh interval |
| `DISABLE_DIRECTORY` | unset | `1` skips the directory entirely, for tests or offline use |
| `USER_AGENT` | `RAPI/1.0 (+https://plutoniumnet.work)` | Sent to upstream providers |

## Adding a provider

1. Add `src/providers/<name>.js` exporting a provider record and its static channels (`id`, `name`, `provider`, `genre`, `url`, `codec`, `bitrate`, `tags`).
2. Register it in `src/providers/index.js`.
3. If it has a metadata API, add a branch in `src/live.js`. Icecast and Shoutcast streams are already covered by the ICY reader.

Routes, ids and the event stream do not change, so clients keep working.

## Deployment

`render.yaml` describes a free Render web service that runs `npm start` with a health check on `/healthz`. Free instances sleep after 15 minutes idle, so the first request after a quiet spell is slow. A periodic `GET /healthz` keeps it awake if that matters.

There is nothing to persist. No database, no disk, no secrets.

## Tests

```bash
npm test
```

The suite covers id encoding, catalogue filtering and paging, the ICY parser across arbitrary chunk boundaries, provider normalisation, and the HTTP surface (404s, CORS preflight, channel JSON) against a real listening server with the directory disabled.

## Limits worth stating

- This is radio, not on-demand. You cannot pick tracks, and the streams are licensed broadcasts played in place.
- Do not cache or rehost the audio, and do not strip station IDs or ads.
- Radio Browser stations are community submissions, so the directory is curated and health checked, not trusted.
