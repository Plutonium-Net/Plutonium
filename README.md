# Plutonium CGAPI

The cloud gaming API behind Plutonium's cloud gaming page. It issues game accounts, serves the game catalogue, starts sessions on upstream game servers and proxies the WebRTC signalling those sessions need.

The root path serves a small page: the CGAPI name, one line about the service, and live health. The player itself runs in the Plutonium client.

## Requirements

- Bun 1.2 or newer
- Network access to the upstream game provider, its backend API and DummyInbox

## Run it

```bash
bun install
cp .env.example .env
bun run start
```

| Command | Action |
| --- | --- |
| `bun run start` | Start the API |
| `bun run dev` | Start and restart on file changes |
| `bun run typecheck` | Run `tsc --noEmit` |

By default it listens on `0.0.0.0:3000`. `GET /health` answers when it is ready.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/` | The service page: name, one line about CGAPI and live health |
| `GET` | `/favicon.png` | The Plutonium icon used by that page |
| `GET` | `/health` | Liveness probe, with `service`, `uptime_s` and `time` |
| `POST` | `/api/accounts` | Issue a ready-to-use account (`201`) |
| `GET` | `/api/catalog/games` | Game catalogue; accepts `locale`, `page`, `size`, `genre` |
| `GET` | `/api/catalog/genres` | Genres; accepts `lang` |
| `GET` | `/api/catalog/games/:id` | One game; accepts `lang` and `profileId` |
| `POST` | `/api/stream` | Start a game session, JSON or server-sent events |
| `GET` | `/api/signal?server=` | WebSocket proxy for WebRTC signalling |

### Accounts

`POST /api/accounts` returns an account that is already signed in upstream:

```json
{
  "success": true,
  "data": {
    "email": "player@example.com",
    "password": "...",
    "token": "...",
    "userId": "...",
    "profileId": "..."
  },
  "source": "pool"
}
```

Accounts are created through Sorastream's backend `/users` endpoint with a DummyInbox address (`dummyinbox.com`), then verified by email and given the free trial. The web signup route is not used because it requires a Turnstile token.

Accounts are prepared in the background and handed out from a pool. If the pool is empty, the request creates one live, which takes longer. `source` reports `pool` or `live`.

The pool is written to `os.tmpdir()/plutonium-cgapi/accounts.json` with owner-only permissions. On a read-only filesystem it stays in memory. Entries older than `POOL_MAX_AGE_HOURS` are dropped when the pool file is loaded at startup; nothing re-checks age after that.

### Sessions

`POST /api/stream` starts a session:

```json
{
  "token": "...",
  "userId": "...",
  "profileId": "...",
  "gameId": "...",
  "gameName": "...",
  "lang": "en-US"
}
```

It answers with the signalling host and an execution token:

```json
{ "success": true, "data": { "server": "stg-plt-1.ludiumlab.com", "execToken": "..." } }
```

Send `Accept: text/event-stream` to get queue progress instead of waiting for a single response. The stream emits `queue`, `ready` and `error` events, and aborts the upstream work if the client disconnects.

```
event: queue
data: {"position":3,"retryIn":5}

event: ready
data: {"server":"stg-plt-1.ludiumlab.com","execToken":"..."}
```

A session can wait up to `QUEUE_TIMEOUT_MS` for a free game server. That is ten minutes by default.

### Signalling

`GET /api/signal?server={server}` upgrades to a WebSocket and proxies the `sorartc-1.0` subprotocol to the game server. Only hostnames matching `ALLOWED_SIGNAL_HOSTS` are accepted.

The client owns the negotiation: it receives the `offer`, produces an answer and sends it back:

```json
{ "id": "server", "type": "answer", "sdp": "..." }
```

After that, media flows between the client and the game server, directly or through their own relay, and the API only carries the handshake.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `NODE_ENV` | `development` | Set to `production` in production |
| `PORT` | `3000` | Listen port |
| `HOST` | `0.0.0.0` | Bind address |
| `LOG_LEVEL` | `info` | Log level; JSON to stdout |
| `POOL_SIZE` | `5` | Accounts kept warm; `0` turns the pool off |
| `POOL_MAX_AGE_HOURS` | `12` | Age at which a pooled account is discarded |
| `REGION_CODE` | `US` | Region sent when starting a session |
| `REQUEST_TIMEOUT_MS` | `20000` | Upstream HTTP timeout |
| `QUEUE_TIMEOUT_MS` | `600000` | Longest wait for a free game server |
| `MAIL_TIMEOUT_MS` | `90000` | Longest wait for a verification email |
| `ALLOWED_SIGNAL_HOSTS` | `.ludiumlab.com` | Comma separated allowlist; a leading dot matches a suffix |


## Deployment

### Render

Render can run Bun from a repository that contains `bun.lock` or sets `BUN_VERSION`.

| Setting | Value |
| --- | --- |
| Runtime | Node.js |
| Build Command | `bun install --frozen-lockfile` |
| Start Command | `bun run start` |
| Health Check Path | `/health` |

Pin Bun with a `BUN_VERSION` environment variable so builds stay reproducible. Leave `PORT` unset; Render injects it and the app binds `0.0.0.0`.

Render's disk is ephemeral, so the pool is rebuilt after a restart. Losing it is not fatal: accounts are created again on demand.

HTTP requests may run for up to 100 minutes on Render, so the ten minute queue fits. WebSockets and server-sent events need no extra configuration.

### systemd

```ini
[Unit]
Description=Plutonium CGAPI
After=network.target

[Service]
Type=simple
User=cgapi
WorkingDirectory=/opt/plutonium-cgapi
EnvironmentFile=/opt/plutonium-cgapi/.env
ExecStart=/usr/local/bin/bun api/index.ts
Restart=always
RestartSec=5
StateDirectory=cgapi

[Install]
WantedBy=multi-user.target
```

### Reverse proxy

```caddyfile
cgapi.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

Set `HOST=127.0.0.1` when the API is only reachable through the proxy. Keep WebSocket upgrades enabled and do not put the API behind a proxy that buffers responses, because that breaks server-sent events.

## Operating notes

- `/health` is unauthenticated and safe for load balancer probes.
- Upstream failures return `500` or `502` with a generic message. Details stay in the logs.
- The pooled account file holds live upstream session tokens. Treat it as a secret, restrict access to it, and rotate accounts rather than copying the file around.
- `SIGTERM` and `SIGINT` drain in-flight requests, with a forced exit after 15 seconds.

## Licence

Source available with required attribution. See `LICENSE`. Any distribution or hosted copy must credit the author visibly.
