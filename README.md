# Plutonium API

The Cloudflare Worker behind `api.plutoniumnet.work`. The client on the `Plutonium` branch calls it for Firebase auth and database access, AI, virtual machine and cloud gaming sessions, proxy sessions, online playable rooms, weather, the revenue script, the ad scripts, music streaming, the soundboard and lyrics.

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
| `/ai/*` | GET, POST | Models, chat, speech, transcription and image generation |
| `/vm/*` | GET, POST | Virtual machine sessions |
| `/net/*` | POST, DELETE | Proxy sessions |
| `/rooms/*` | GET, POST, WebSocket | Playable rooms |
| `/weather` | GET | Geolocation and current weather |
| `/revenue` | GET, HEAD | Mirror of the site's test output |
| `/ads/*` | GET, POST | Ad configuration, mirrored ad scripts and the admin unlock |
| `/music/*` | any | Pass-through proxy for the music instance |
| `/soundboard/*` | GET, HEAD | Sound catalogue, audio, assets and pad markup |
| `/lyrics` | GET | Word-timed and line-synced lyrics |
| `/checkurl/*` | GET | Proxy to the TGLSC LTSLink URL scanner |
| `/surl/*` | GET, POST, PATCH | Store for the SURL short link Worker |
| `/paste/*` | GET, POST, PUT, DELETE | Pastebin |
| `/favicon` | GET, HEAD | Website favicon lookup and cache |
| `/title` | GET, HEAD | Page title lookup and cache |
| `/search` | GET, HEAD | Web search through Exa (DuckDuckGo Lite fallback) |
| `/admin/reload` | GET, HEAD | Reload every open client signed in with one user ID |
| `/party-games/*`, `/api/game-parties/*`, `/game-assets/*` and related paths | GET, POST, WebSocket | Chirp multiplayer game server (session, CSRF, key, assets, sockets) |

### Firebase gateway

`/config` returns the public Firebase web config. `/auth` covers the email flow (`/auth/email`, `/auth/signup`, `/auth/reset`, `/auth/update`, `/auth/password`, `/auth/delete`), provider work (`/auth/providers`, `/auth/link`, `/auth/unlink`) and OAuth (`/auth/oauth/start`, `/auth/oauth/callback`, with `provider` and `mode` parameters).

Chirp is a custom provider. Sign in uses Chirp Partner Connect at `https://chirp0.com/partner-connect` with PKCE: `/auth/oauth/start?provider=chirp` sends the popup to Chirp, and Chirp returns to `/auth/chirp/callback`. The callback exchanges the code for `{ sub, name }`, matches the account by `sub` and mints a Firebase custom token for the user. Linking uses `/auth/chirp/link` to get a one-time nonce, then opens the same popup in `mode=link`; the callback stores the link in the `PLU_AUTH` KV binding. Register the callback URL (`https://api.plutoniumnet.work/auth/chirp/callback` unless `CHIRP_CALLBACK` is set) with Chirp.

`/firestore/*` and `/rtdb/*` forward to the project's REST endpoints, so the browser never holds privileged credentials. Requests that act on a user's data carry a Firebase ID token as a bearer token and the Worker verifies it with `lib/token.js`.

### Multiplayer games

This Worker serves the Chirp multiplayer game paths (`/party-games/*`, `/api/game-parties/*`, `/api/party/runtime/*`, `/api/chirpetleague/profile`, `/game-assets/*`, `/game-party-ui/*`, `/chirpetleague/web/*`, `/work/play/chirpetleague`, `/api/solo/granny28/*`). The static party page, CSS and widget stay on the main site; the page and app call this Worker directly with credentials. Sessions use a Firebase ID token (`Authorization: Bearer`) or the signed `plu_party_session` cookie, and `CHIRP_PARTY_KEY` stays in this Worker's secrets. The site origin comes from `SITE_URL` (default `https://plutoniumnet.work`), and the approved origin plus local development origins are allowed by CORS.

### AI

`GET /ai/models` lists the chat models on offer. `POST /ai/chat` streams completions, `POST /ai/tts` speaks text (Orpheus voices, 3000 characters), `POST /ai/transcribe` runs Whisper, and `GET /ai/ratelimit` reports what a user has left in the window. Limits are per user in KV with a 12 hour window, and a client may send its own Groq key (`gsk_` prefix) to work against its own quota.

`POST /ai/image` takes `{ "prompt": "..." }` (up to 2048 characters) and returns `{ "image": "data:image/jpeg;base64,...", "remaining": n }`. It runs `@cf/black-forest-labs/flux-1-schnell` through the Workers AI binding `AI` declared in `wrangler.toml`, so no extra key is needed. Images have their own limit of 20 per user every 12 hours. Without the binding the route answers `500` and `/healthz` reports `AI images` as not ok.

### Sessions

`/vm/stats` reports the virtual machine limits and whether Hyperbeam is configured. `/vm/session` creates a streamed desktop, at most two per user per 15 minutes. `/net/session` creates a proxy session token, `DELETE /net/session` ends one and `DELETE /net/sessions` ends them all.

### Rooms

`POST /rooms/create` reserves a room code. Afterwards `/rooms/<game>/<code>` reads the board and `/rooms/<game>/<code>/ws` is the game socket. Games are `chess`, `checkers`, `connect4` and `battleship`, codes are five characters from an unambiguous alphabet, and players are limited to 20 rooms an hour.

Game state lives in the `GAME_ROOM` Durable Object, one object per room, so the HTTP half stays stateless. Reads and sockets need a signed in player: the room code alone is not a credential. Set `PLAYABLES_DEV_AUTH=1` locally to accept `dev:alice` style tokens instead of Firebase ID tokens, never in production.

### Weather

`GET /weather` resolves an address (`?ip=`, or the caller's `CF-Connecting-IP`) through keyless geolocation providers, then asks open-meteo for the current conditions. Cloudflare's egress addresses are shared, so several providers are tried in order and answers are cached for ten minutes.

### Revenue

`GET /revenue` fetches `REVENUE_URL` and mirrors it. The upstream serves real script bytes only to browser user agents, so the request carries one, and it gives up after ten seconds.

### Ads

The client never loads an ad script from the ad network. Each slot is mirrored here from its own env var:

| Route | Mirrors |
| --- | --- |
| `GET /ads/banner.js` | `AD_BANNER_URL` |
| `GET /ads/social.js` | `AD_SOCIAL_URL` |
| `GET /ads/popunder.js` | `AD_POPUNDER_URL`, or `REVENUE_URL` when that is unset |

`GET /ads/config` tells the client what exists and how long each play screen lasts. The reply looks like this:

```json
{
  "enabled": true,
  "seconds": { "game": 5, "cloud": 5, "vm": 10 },
  "slots": {
    "banner": { "configured": true, "src": "https://api.plutoniumnet.work/ads/banner.js", "container": "container-86e2b98bae93129c2b364eddf8c6f63b" },
    "social": { "configured": true, "src": "https://api.plutoniumnet.work/ads/social.js" },
    "popunder": { "configured": true, "src": "https://api.plutoniumnet.work/ads/popunder.js" }
  },
  "unlock": { "password": true, "stripe": false }
}
```

`POST /ads/unlock` with `{ "password": "..." }` and a bearer ID token turns ads off for that account. The Worker compares the password with `ADMIN_PASSWORD` in constant time, rate limits attempts to five per 15 minutes per user, then writes `adsDisabled: true` to the caller's `users/<uid>/preferences` document with the caller's own token. A wrong password is a `403`.

`POST /ads/checkout` answers `501` for now. It is the place the paid way to turn ads off will live.

### Music

`/music/*` forwards to the MAPI instance named by `MUSIC_ORIGIN` at its root, so `/music/api/music/stream` here becomes `<origin>/api/music/stream` there. If an older instance is mounted under a path such as `/music`, include that path in `MUSIC_ORIGIN`. Methods, query strings and the `Range` headers pass through untouched, which is what makes seeking in the audio stream work. Only hop-by-hop and recomputed headers are dropped.

When the music source is `lyra`, `lyra.zip` or `https://lyra.zip`, the Worker answers `/music/api/music/search`, `/browse`, `/stream`, `/cache`, `/art` and `/source` itself from Lyra's `api/music` routes. Lyra is also the default when no source is given and `MUSIC_SOURCE` is not set. Every Lyra call asks for `source=yt`, so search and browse use YouTube Music tracks and playback uses Lyra's direct YouTube Music MP4 stream with range support. Tracks are mapped to Plutonium's client shape. Pass `?source=lyra.zip` on a request, or set `MUSIC_SOURCE` to a non-Lyra value such as `music` to use MAPI instead. `MUSIC_ORIGIN` is not needed for Lyra requests.

### Soundboard

`/soundboard/instants` serves the myinstants catalogue from its public HTML pages with `page`, `take` and `name` parameters. Each HTML page holds 36 sounds, so a `take` of 100 reads the pages that cover that range and returns one list. Search uses the same HTML pages, so it works past page 3. `/soundboard/audio` and `/soundboard/asset` relay the sound files and sprites, and `/soundboard/buttons` returns the pad markup and its stylesheet for a batch of slugs, read in groups of eight. Answers are cached at the edge.

### Check URL

`/checkurl/*` proxies the TGLSC LTSLink API (`https://live.glseries.net/api/v1`) so the browser never holds the TGLSC token. The token comes from `TGLSC_TOKEN`.

`GET /checkurl/check?url=example.com` checks one URL on all filters and returns the upstream JSON (`results` list, `usage`). Add `filter=<key>` to check one filter. `GET /checkurl/filters` lists all filter keys and names and is cached for an hour. Upstream errors keep their status and body (`MISSING_URL`, `INVALID_TLD`, `WEEKLY_LIMIT`, `CHECK_FAILED`, ...). A missing `TGLSC_TOKEN` answers `503` with `NO_TOKEN_CONFIGURED`, a slow upstream answers `504` with `UPSTREAM_TIMEOUT`, and an unreachable upstream answers `502` with `UPSTREAM_ERROR`.

Each URL scanned counts as one request toward the token's weekly limit (2,500 by default, reset every Monday at 00:00 UTC). The burst limit is 10 requests per 5 seconds and the per-minute limit is 60 requests.

### SURL store

`/surl/*` is the Firestore store for the SURL Worker on `plul.ink`. The SURL Worker holds no Firebase credentials of its own. It reaches this route over the Workers service binding and sends the shared `SURL_KEY` in the `X-Plu-Service` header. Every request without the key gets `403`, and a missing `SURL_KEY` gets `503`. The service account (`FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY`) does the Firestore work.

Only the two short link collections are reachable: `surl_links` and `surl_reports`.

| Route | Methods | Purpose |
| --- | --- | --- |
| `/surl/doc/<collection>/<id>` | GET, PATCH | Read a document, or update the listed fields (`{ data, mask }`) |
| `/surl/doc/<collection>/<id>/create` | POST | Create the document only when it does not exist (`{ data }`) |
| `/surl/list/<collection>?uid=` | GET | Rows where `uid` matches |
| `/surl/active/<collection>` | GET | Rows where `deleted` is false, for the daily cleanup |
| `/surl/add/<collection>` | POST | Add a document with a generated id (`{ data }`) |

### Pastebin

`/paste/*` stores pastes in Firestore: `surl_pastes/<id>` holds the metadata and `surl_pastes/<id>/versions/<n>` holds each saved version of the body. Bodies use the service account and follow the same 1 MB document limit; the Worker enforces a 200 KB cap. Signed-in users only; the limit is 60 new pastes per hour per user (`PLU_RATE_LIMIT`, scope `paste-create`). Reports go to `surl_reports` (`kind: paste`), limited to 20 per hour per IP.

| Route | Methods | Purpose |
| --- | --- | --- |
| `/paste` | POST | Create a paste (`{ title, content, language, visibility, expiresIn, burn, id }`) |
| `/paste/mine` | GET | List the caller's active pastes |
| `/paste/<id>` | GET, PUT, DELETE | View (optional `?v=` for owners), save a new version, delete |
| `/paste/<id>/raw` | GET | Plain text body |
| `/paste/<id>/versions` | GET | Version list, owner only |
| `/paste/<id>/versions/<n>` | GET | One version's content, owner only |
| `/paste/<id>/restore` | POST | Copy an old version into a new version (`{ version }`) |
| `/paste/report` | POST | Report a paste |

Ids are 3 to 6 characters (`a-z`, `0-9`, `-`, `_`), custom or random, and are never reused. Visibility is `unlisted` (anyone with the link) or `private` (owner only). Expiry is `never`, `1h`, `1d`, `7d` or `30d`. A paste with `burn: true` is cleared after the first read by anyone other than the owner. Languages are limited to `text`, `json`, `javascript`, `typescript`, `html`, `css`, `markdown`, `python` and `bash`; other values become `text`. The daily cron (`0 4 * * *`) clears expired pastes through `cleanupExpiredPastes`.

### Favicon

`GET /favicon?url=example.com` returns the website's icon as image bytes, with `Access-Control-Allow-Origin: *` so the client can use it in an `<img>` tag. The Worker reads the site's HTML and picks the best `<link rel="icon">` (apple-touch-icon and larger `sizes` first, data URLs included), then falls back to `/favicon.ico`. It answers with the real image type, checked from the image bytes, and caps icons at 512 KB. A site with no usable icon gets a plain globe SVG.

The origin is cached at the edge for 7 days, and misses for 1 hour. Only public hosts work: `localhost`, private IP ranges and IPv6 literals answer `400`. `url` may be a domain or a full URL; only its origin is used. `domain` works as an alias for `url`.

### Page title

`GET /title?url=https://example.com/page` reads a page and returns `{ "title": "...", "url": "..." }`. It uses the `<title>` text first, then the `og:title` or `twitter:title` meta tag. HTML entities are decoded, tags are stripped, whitespace is collapsed and the title is capped at 300 characters. Only public hosts work: `localhost`, private IP ranges and IPv6 literals answer `400`. A page with no title answers `404` with `TITLE_NOT_FOUND`. Titles are cached at the edge for 7 days. A bare domain becomes `https://` and its root page.

### Search

`GET /search?q=rust&page=1` returns web results: `{ "query", "page", "results": [{ "title", "url", "snippet", "site" }], "hasMore" }`. Pages hold 10 results and `page` runs from 1 to 10. Answers are cached at the edge for 5 minutes.

With `EXA_API_KEY` set, the route calls `POST https://api.exa.ai/search` with `type: "lite"` and `contents.highlights: true`. `site` is the result URL's host. Exa has no page parameter, so page `n` asks for `n * 10` results (at most 100) and keeps the new rows. When Exa fails (bad key, out of credits, rate limit, outage), the route tries DuckDuckGo Lite so search still works; the error body keeps Exa's `reason` (its error tag) and `upstream` message when both fail. `SEARCH_AUTH`, `SEARCH_CREDITS`, `SEARCH_RATE_LIMIT` and `SEARCH_ERROR` cover the Exa failures.

Without `EXA_API_KEY` the route falls back to DuckDuckGo Lite: it posts to `lite.duckduckgo.com/lite/` (the no-JavaScript page) and reads the result rows, unwrapping links to the real site URL. When DuckDuckGo shows its bot check, the route answers `503` with `SEARCH_CHALLENGE`. A missing `q` or a query over 256 characters answers `400`. A slow upstream answers `504` with `SEARCH_TIMEOUT`.

`POST /search/answer` with `{ "query": "...", "results": [{ "title", "url", "snippet" }] }` streams a short Stelena answer grounded in those results. It calls Groq (`openai/gpt-oss-20b`) with `GROQ_API_KEY` and returns OpenAI-style SSE chunks (`data: {...}`). It has no sign-in check and no rate limit. Up to 8 results are used as context, the query is capped at 256 characters, and errors use `ANSWER_ERROR` or `ANSWER_TIMEOUT`.

### Admin reload

`GET /admin/reload?password=<ADMIN_PASSWORD>&uid=<user id>` makes every open client signed in with that user ID reload its page. `admin_password` and `user_id` work as parameter aliases. The Worker checks the password with `ADMIN_PASSWORD` in constant time, then writes one fresh signal to RTDB at `reload_signal/<uid>`. Every open client of that user polls its own signal and reloads when the signal id changes. A wrong password answers `403`, and a missing or invalid user ID answers `400`. Visiting `/admin/reload` with no query string shows a small form with the same fields.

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
| `CHIRP_CLIENT_ID`, `CHIRP_CLIENT_SECRET` | Chirp sign in through Chirp Partner Connect |
| `CHIRP_CALLBACK` | Chirp callback URL, defaults to `<worker origin>/auth/chirp/callback` |
| `CHIRP_PARTY_KEY` | Chirp multiplayer server key (`cpg_...`) for `/party/*` |
| `CHIRP_PARTY_ORIGIN` | Chirp origin for `/party/*`, defaults to `https://chirp0.com` |
| `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Service account key for Firebase custom tokens (Chirp users) and the Firebase wallpaper name cache |
| `SITE_URL` | OAuth redirect base |
| `GROQ_API_KEY` | AI chat, speech and transcription |
| `HYPERBEAM_API_KEY` | Virtual machine and cloud gaming sessions |
| `MUSIC_ORIGIN` | Base URL of the MAPI instance behind `/music` |
| `MUSIC_SOURCE` | Default music source; defaults to Lyra, set to a non-Lyra value such as `music` to use MAPI |
| `LYRA_BASE` | Lyra origin for search, home and playback, defaults to `https://lyra.zip` |
| `REVENUE_URL` | Site whose test output `GET /revenue` mirrors, and the popunder fallback |
| `AD_BANNER_URL` | Banner script that `GET /ads/banner.js` mirrors |
| `AD_BANNER_CONTAINER` | Banner slot element id, defaults to the network's `container-86e2b98bae93129c2b364eddf8c6f63b` |
| `AD_SOCIAL_URL` | Social bar script that `GET /ads/social.js` mirrors |
| `AD_POPUNDER_URL` | Popunder script that `GET /ads/popunder.js` mirrors |
| `ADMIN_PASSWORD` | Password that turns ads off for an account |
| `PLU_RATE_LIMIT` | KV binding for per-user limits |
| `PLU_AUTH` | KV binding that stores linked sign-in providers |
| `GAME_ROOM` | Durable Object binding for rooms |
| `PLAYABLES_DEV_AUTH` | Local only: accept `dev:<name>` tokens |
| `TGLSC_TOKEN` | TGLSC LTSLink API token (`gl_...`) for `/checkurl/*` |
| `EXA_API_KEY` | Exa web search key (`x-api-key`) for `/search` |
| `SURL_KEY` | Shared key that the SURL Worker sends in `X-Plu-Service` for `/surl/*` |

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
