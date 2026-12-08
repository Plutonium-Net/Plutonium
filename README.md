# Plutonium API

The Cloudflare Worker behind `api.plutoniumnet.work`. The client on the `Plutonium` branch calls it for Firebase auth and database access, AI, virtual machine and cloud gaming sessions, proxy sessions, online playable rooms, weather, the revenue script, music streaming, the soundboard and lyrics.

It is a single ES module Worker (`index.js`) that dispatches to `routes/` by path. Every response carries `Access-Control-Allow-Origin: *`, so the client can call the Worker from any origin it is served on. Rate limited routes use the `PLU_RATE_LIMIT` KV namespace and are keyed per signed in user.

## Routes

| Route | Methods | Purpose |
| --- | --- | --- |
| `/` | GET | Landing page and endpoint index |
| `/healthz` | GET | Component health, `200` when every group is configured, `503` when one is not |
| `/config` | GET | Firebase web configuration |
| `/auth/*` | POST, GET | Email auth, provider linking and OAuth |
| `/firestore/*` | GET, POST, PATCH, DELETE | Firestore gateway |
| `/rtdb/*` | GET, POST, PUT, PATCH, DELETE | Realtime Database gateway |
| `/ai/*` | GET, POST | Models, chat, speech and transcription |
| `/vm/*` | GET, POST | Virtual machine sessions |
| `/net/*` | POST, DELETE | Proxy sessions |
| `/rooms/*` | GET, POST, WebSocket | Playable rooms |
| `/weather` | GET | Geolocation and current weather |
| `/revenue` | GET, HEAD | Mirror of the site's test output |
| `/music/*` | any | Pass-through proxy for the music instance |
| `/soundboard/*` | GET, HEAD | Sound catalogue, audio, assets and pad markup |
| `/lyrics` | GET | Word-timed and line-synced lyrics |

### Firebase gateway

`/config` returns the public Firebase web config. `/auth` covers the email flow (`/auth/email`, `/auth/signup`, `/auth/reset`, `/auth/update`, `/auth/password`, `/auth/delete`), provider work (`/auth/providers`, `/auth/link`, `/auth/unlink`) and OAuth (`/auth/oauth/start`, `/auth/oauth/callback`, with `provider` and `mode` parameters).

`/firestore/*` and `/rtdb/*` forward to the project's REST endpoints, so the browser never holds privileged credentials. Requests that act on a user's data carry a Firebase ID token as a bearer token and the Worker verifies it with `lib/token.js`.

### AI

`GET /ai/models` lists the chat models on offer. `POST /ai/chat` streams completions, `POST /ai/tts` speaks text (Orpheus voices, 3000 characters), `POST /ai/transcribe` runs Whisper, and `GET /ai/ratelimit` reports what a user has left in the window. Limits are per user in KV with a 12 hour window, and a client may send its own Groq key (`gsk_` prefix) to work against its own quota.

### Sessions

`/vm/stats` reports the virtual machine limits and whether Hyperbeam is configured. `/vm/session` creates a streamed desktop, at most two per user per 15 minutes. `/net/session` creates a proxy session token, `DELETE /net/session` ends one and `DELETE /net/sessions` ends them all.

### Rooms

`POST /rooms/create` reserves a room code. Afterwards `/rooms/<game>/<code>` reads the board and `/rooms/<game>/<code>/ws` is the game socket. Games are `chess`, `checkers`, `connect4` and `battleship`, codes are five characters from an unambiguous alphabet, and players are limited to 20 rooms an hour.

Game state lives in the `GAME_ROOM` Durable Object, one object per room, so the HTTP half stays stateless. Reads and sockets need a signed in player: the room code alone is not a credential. Set `PLAYABLES_DEV_AUTH=1` locally to accept `dev:alice` style tokens instead of Firebase ID tokens, never in production.

### Weather

`GET /weather` resolves an address (`?ip=`, or the caller's `CF-Connecting-IP`) through keyless geolocation providers, then asks open-meteo for the current conditions. Cloudflare's egress addresses are shared, so several providers are tried in order and answers are cached for ten minutes.

### Revenue

`GET /revenue` fetches `REVENUE_URL` and mirrors it. The upstream serves real script bytes only to browser user agents, so the request carries one, and it gives up after ten seconds.

### Music

`/music/*` forwards to the instance named by `MUSIC_ORIGIN` under its own `/music` mount, so `/music/api/music/stream` here becomes `<origin>/music/api/music/stream` there. Methods, query strings and the `Range` headers pass through untouched, which is what makes seeking in the audio stream work. Only hop-by-hop and recomputed headers are dropped.

### Soundboard

`/soundboard/instants` serves the myinstants catalogue with `page`, `take` and `name` parameters. Because the upstream hands out ten sounds at a time, a `take` of 100 fans out over ten upstream pages and comes back as one list. `/soundboard/audio` and `/soundboard/asset` relay the sound files and sprites, and `/soundboard/buttons` returns the pad markup and its stylesheet for a batch of slugs. Answers are cached at the edge.

### Lyrics

`GET /lyrics?track=&artist=&album=&duration=` asks SyncLRC for word-timed karaoke LRC and LRCLIB for line-synced and plain text at the same time, and answers with both:

```json
{
  "track": "Yellow",
  "artist": "Coldplay",
  "synclrc": { "id": "...", "karaoke": "[00:33.64]<00:33.64>Look ...", "synced": "[00:33.64]Look at the stars", "plain": "..." },
  "lrclib": { "syncedLyrics": "[00:33.63] Look at the stars", "plainLyrics": "..." }
}
```

The client picks what it can use, preferring word timings. Album and duration are optional matching hints. Answers are cached for a day, which matters because SyncLRC allows 30 requests a minute per address and every visitor would otherwise share the Worker's. SyncLRC sits behind a managed challenge that lets browsers through and challenges plain scripts, so the upstream call carries a browser user agent. Each upstream has an eight second deadline and a failing service simply contributes `null`. Missing `track` or `artist` is a `400`, and a track neither service knows is a `404`.

## Configuration

Set these with `wrangler secret put` for anything sensitive. `wrangler.toml` holds the bindings that are not secrets.

| Name | Used for |
| --- | --- |
| `FIREBASE_API_KEY` | Firebase project access |
| `FIREBASE_PROJECT_ID` | Token verification and project checks |
| `FIREBASE_DATABASE_URL` | Realtime Database gateway |
| `FIREBASE_APP_ID` | Firebase app identity |
| `FIREBASE_MESSAGING_SENDER_ID` | Firebase app identity |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub sign in |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign in |
| `SITE_URL` | OAuth redirect base |
| `GROQ_API_KEY` | AI chat, speech and transcription |
| `HYPERBEAM_API_KEY` | Virtual machine and cloud gaming sessions |
| `MUSIC_ORIGIN` | Origin of the music instance behind `/music` |
| `REVENUE_URL` | Site whose test output `GET /revenue` mirrors |
| `PLU_RATE_LIMIT` | KV binding for per-user limits |
| `GAME_ROOM` | Durable Object binding for rooms |
| `PLAYABLES_DEV_AUTH` | Local only: accept `dev:<name>` tokens |

`GET /healthz` reports each group separately, so a missing key shows up as `degraded` with the group named, rather than as a broken page.

## Local development

Install from the repository root and start Wrangler:

```bash
bun install
bun run dev
```

`bun run dev` is `wrangler dev`, which serves the Worker on `http://127.0.0.1:8787`. Point the client at it with the variables in the client README, for example `VITE_LYRICS_API=http://127.0.0.1:8787/lyrics`. For playable rooms, start with `PLAYABLES_DEV_AUTH=1` so `dev:alice` works as a token.

The Worker imports TypeScript rules modules under `lib/playables/`, which Wrangler bundles on its own. `bun run build` produces a standalone bundle in `dist/` for inspection.

## Tests

The rules and room tests are plain Node scripts that print a pass or fail line:

```bash
node test/connect4-rules.mjs
node test/checkers-rules.mjs
node test/battleship-rules.mjs
node test/battleship-room.mjs
node test/rooms.mjs
```

## Deploy

```bash
bun run deploy
```

`wrangler.toml` names the Worker `plutonium-api`, points it at `api.plutoniumnet.work/*` on the `plutoniumnet.work` zone, serves `public/` as static assets, and declares the `PLU_RATE_LIMIT` KV namespace and the `GAME_ROOM` Durable Object with its SQLite migration. A request that matches a file in `public/` is answered with that file; everything else reaches the Worker.
