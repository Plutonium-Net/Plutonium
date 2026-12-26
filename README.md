# Stelena

The Plutonium Discord bot. One Node process connects to the Discord gateway and serves a small HTTP API on the same port. That API feeds the public status page, the verification site and the in-app online counter.

Stelena handles verification, welcome cards, announcements, a feedback form, encrypted pChat file storage, an uptime monitor and an audit log.

## Requirements

- Node.js 20 or newer
- A Discord application with a bot token
- A Firebase project for verification records, feedback and logs
- Optional: a Cloudflare Turnstile widget for the verification page
- A host that keeps a process and a WebSocket connection alive, such as Render

## Run it

```bash
npm install
# create .env in the project root with the variables below, or set them in your host
npm run build
npm start
```

| Script | Action |
| --- | --- |
| `build` | Copy `src/` to `dist/` |
| `start` | Run `dist/index.js` |
| `dev` | Run `src/index.js` directly |
| `deploy-commands` | Register slash commands |
| `check-verification` | Offline checks for the verification path |
| `check-audit-log` | Offline checks for the audit log and `/logs` |

`DISCORD_TOKEN` and `CLIENT_ID` are required; the process exits with a message if either is missing. `GET /healthz` answers once the HTTP side is listening. `GET /` serves the holder page, which reads `GET /health` every 15 seconds.

## Commands

| Command | Purpose |
| --- | --- |
| `/panelchannel` | Set up, repost or disable the verification panel |
| `/unverified`, `/verified` | Grant the unverified role, or list members who passed |
| `/announcements` | Post and manage the announcements panel |
| `/partnerping` | Post the partner ping role panel, or give the partner ping role to everyone (`panel`, `granteveryone`) |
| `/logs` | Read the bot's activity log, filtered by category or user |
| `/servers`, `/invite`, `/leave` | List servers, create an invite, leave a server |
| `/seticon`, `/say`, `/purge`, `/rewelcome` | Branding, messages, cleanup, welcome resend |
| `/simstatus`, `/endstatussim` | Rehearse a status level without touching real checks |
| `/testwelcome`, `/ping`, `/help` | Diagnostics |

Commands are gated to one staff role id, checked centrally in the interaction dispatcher before any handler runs. A member without it gets a private refusal, and autocomplete returns nothing for gated commands. Change the role id in `src/events/index.js` for your own server.

## HTTP API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/status` | Uptime monitor snapshot; `?format=text` for a plain table |
| `WS` | `/status/ws` | Live snapshots and a one-second countdown tick |
| `GET` | `/api/status` | Read-only status snapshot for the status page; needs `STATUS_API_KEY` |
| `GET` | `/online` | Online member counts, cached up to 30 seconds |
| `GET` | `/feedback/types` | Categories the feedback form offers |
| `POST` | `/feedback` | Submit a report |
| `GET` | `/partners` | Partner list built from the forum channel set in `PARTNERS_FORUM_CHANNEL_ID`; needs no key |
| `POST` | `/pchat/files` | Store an encrypted pChat file; needs a Firebase bearer token or `PCHAT_FILES_API_KEY` |
| `GET` | `/pchat/files/:id` | Download an encrypted pChat file; needs a Firebase bearer token or `PCHAT_FILES_API_KEY` |
| `GET` | `/pchat/files/lookup?key=` | Find the newest complete encrypted cache upload for a key; needs a Firebase bearer token or `PCHAT_FILES_API_KEY` |
| `POST` | `/verify/complete` | Called by the verification page after a captcha pass |
| `GET` | `/` | The holder page |
| `GET` | `/favicon.png` | The white Plutonium icon |
| `GET` | `/health` | JSON: status, service, time, uptime_s for the page |
| `GET` | `/healthz` | Liveness probe |

Status, online and verification responses are `Cache-Control: no-store`; `/feedback/types` is cached for five minutes. CORS reflects the request origin, so the status page and verification site can call the bot directly.

### Status

`GET /status` returns `200` with a snapshot, or `503` with `{ "status": "starting" }` before the first check pass finishes.

```json
{
  "level": "partial",
  "label": "Partially degraded",
  "updatedAt": "2026-10-09T12:00:04.117Z",
  "checkSeconds": 60,
  "nextCheckAt": "2026-10-09T12:01:04.117Z",
  "secondsUntilNextCheck": 43,
  "totals": { "total": 23, "up": 22, "slow": 1, "down": 0 },
  "targets": [
    {
      "id": "home",
      "name": "Plutonium Main Site",
      "status": "up",
      "httpStatus": 200,
      "responseMs": 142,
      "uptimePercent": 99.93
    }
  ]
}
```

`level` is `operational`, `partial`, `major` or `unknown`. Any answer below HTTP 500 counts as reachable, so a `401` from an auth-gated endpoint is reported up. A target is `slow` when it answers but takes longer than `STATUS_SLOW_MS`.

`nextCheckAt` and `secondsUntilNextCheck` are `null` while a pass is running. Treat that as "refreshing now", not as zero.

### Live status socket

Connect to `/status/ws` and read JSON frames:

| `type` | When | Payload |
| --- | --- | --- |
| `starting` | On connect, before the first pass | `message` only |
| `snapshot` | On connect and after each pass | Full snapshot in `data` |
| `tick` | Once a second between passes | Full snapshot with a recomputed countdown |

Every frame carries `sentAt`, so a client can correct for clock drift. Upgrades on other paths are rejected, and with no subscribers no frames are produced.

### pChat files

`POST /pchat/files` stores an encrypted file in the private Discord channel named by `PCHAT_FILES_GUILD_ID` and `PCHAT_FILES_CHANNEL_ID`. The browser encrypts the bytes before upload, and the file name is random so Discord does not learn the original name. Files can be up to 10 MB. The reply is `{ "ok": true, "id": "...", "size": 123 }`.

`GET /pchat/files/:id` returns the stored bytes as `application/octet-stream` with `Content-Disposition: attachment; filename="pchat-file.bin"`.

The normal routes need a Firebase bearer token. A machine client such as MAPI can send `x-api-key: <PCHAT_FILES_API_KEY>` instead. All routes answer `503` when the file channel is not configured.

`POST /pchat/files` also accepts optional cache metadata: `key`, `upload`, `part`, `total` and `type`. With a valid key it names the attachment `mapi_<key>_<upload>_<part>of<total>_<type>.bin` instead of a random pChat name. `GET /pchat/files/lookup?key=<key>` scans the file channel for the newest complete upload of that key and answers `{ "ok": true, "contentType": "...", "parts": ["..."] }`, or `404` when none exists.

### Partners

`GET /partners` reads every thread in the forum channel named by `PARTNERS_FORUM_CHANNEL_ID`: active threads and up to 1000 archived threads. Each thread is one partner. The thread title is the partner name and the starter message is the ad text. Embed titles, descriptions and fields and image attachments are added to the text. The reply is `{ "ok": true, "partners": [...], "updatedAt": "..." }`; each partner carries `id`, `name`, `markdown`, `discord`, `links`, `author` and `threadUrl`. The first Discord invite link becomes `discord`; every other URL becomes an entry in `links`. The list is cached for 60 seconds. `503` means the channel id is not set or the bot is still starting; `502` means the channel is missing, is not a forum channel or could not be read.

Set `PARTNERS_EXCLUDE_THREAD_ID` to one thread id to skip that post, such as a rules or requirements post. Only posts that carry a Discord invite are listed.

The bot needs View Channel and Read Message History in the forum channel. Discord returns message text over the REST API only when the **Message Content** privileged intent is enabled in the Developer Portal, so enable it or the ads will have no text.

### Verification callback

```http
POST /verify/complete
Authorization: Bearer <Firebase ID token>
Content-Type: application/json

{ "token": "<t value from the link>", "captchaToken": "<Turnstile token>" }
```

The page never says who to verify; the signed link token does. A callback secret can be used instead of a Firebase token. Errors name the reason: `401 unauthorized`, `403 captcha_failed`, `404 invalid_token`, and `409` for links that were already used.

## Verification

`/panelchannel setup` turns the channel into a verification panel with one button. Clicking it replies privately with a personal link to the captcha site, signed with `VERIFY_TOKEN_SECRET`. Links expire after 15 minutes and work once.

New members get the `Unverified` role on join, and the role is pinged once a day at `VERIFY_PING_HOUR_UTC`. Passing the check swaps it for the verified role.

The bot needs View Channel, Send Messages, Manage Messages and Read Message History in the panel channel, and Manage Roles with its role above both verification roles. It requests the Guilds, Guild Members, Guild Presences and Guild Messages intents; the first two of those privileged intents must be enabled in the developer portal. Message Content is needed for `/say`, not for panel cleanup.

## Audit log

Commands and actions are appended to `botLogs` in the verification Firebase project. `/logs` reads them back with a category or user filter.

Two background tickers write one entry per tick, which is about 4.3k writes a day. `AUDIT_LOG=false` turns the log off. Retention is set by `AUDIT_LOG_RETENTION_DAYS` and deleted by a Firestore TTL policy on `expireAt`; the bot deletes nothing itself.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `DISCORD_TOKEN` | required | Bot token |
| `CLIENT_ID` | required | Application id |
| `GUILD_ID` | unset | Register commands to one guild instead of globally |
| `PORT` | `3000` | HTTP API port |
| `NODE_ENV` | `development` | Set to `production` on a host |
| `WELCOME_CHANNEL_ID` | built in | Where welcome cards are posted |
| `WELCOME_CARD` | `true` | `false` disables the rendered welcome card |
| `WELCOME_CARD_BACKGROUND` | unset | Background image for the card |
| `ROTATE_ICONS` | `true` | Rotate the bot avatar through the icon set |
| `ICON_GUILD_ID` | unset | Guild whose icon rotation follows |
| `SYNC_BOT_AVATAR` | `true` | Keep the avatar in step with the guild icon |
| `THEME_ROLE_ID`, `SYNC_ROLE_COLOR` | built in, `true` | Mirror the guild accent onto a role |
| `PROFILE_GUILD_ID` | unset | Guild used for member profile lookups |
| `REGISTER_COMMANDS` | `true` | Register slash commands at startup |
| `ANNOUNCEMENTS_CHANNEL_ID`, `ANNOUNCEMENTS_ROLE_ID` | built in | Announcements panel and the role its buttons hand out |
| `PARTNER_PING_CHANNEL_ID` | announcements channel | Where `/partnerping panel` posts the partner ping panel |
| `PARTNER_PING_ROLE_ID` | unset | Role the partner ping panel and `/partnerping granteveryone` hand out |
| `FEEDBACK_CHANNEL_ID`, `FEEDBACK_PING_ROLE_ID` | built in, unset | Where reports land and who gets pinged |
| `PARTNERS_FORUM_CHANNEL_ID` | unset | Forum channel whose posts (threads) are the partner ads on the website |
| `PARTNERS_EXCLUDE_THREAD_ID` | unset | One thread id to leave off the partner list (optional) |
| `PCHAT_FILES_GUILD_ID`, `PCHAT_FILES_CHANNEL_ID` | unset | Private Discord server and channel for encrypted pChat files |
| `PCHAT_FILES_API_KEY` | unset | Shared service key accepted as `x-api-key` on the pChat file routes |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CONFIG_URL` | unset, built in | Feedback storage |
| `STATUS_MONITOR` | `true` | Run the uptime monitor |
| `STATUS_INTERVAL_MS` | `60000` | Time between check passes, minimum 15 seconds |
| `STATUS_TIMEOUT_MS` | `10000` | Per-target timeout |
| `STATUS_SLOW_MS` | `2500` | Threshold for the slow state |
| `STATUS_TARGETS_URL` | plutoniumnet.work/status.json | Published target list |
| `STATUS_TARGETS_FILE` | `status.json` | Local fallback for the target list |
| `STATUS_TARGETS_REFRESH_MS` | `300000` | Target list refresh, minimum 30 seconds |
| `STATUS_API_KEY` | unset | Key accepted by `/api/status` |
| `VERIFY_ROLE_ID`, `UNVERIFIED_ROLE_ID` | built in | Roles the panel hands out |
| `VERIFY_SITE_URL` | verify.plutoniumnet.work | Where the panel links |
| `VERIFY_TOKEN_SECRET` | unset | Signs verification links |
| `VERIFY_CALLBACK_SECRET` | unset | Alternative to a Firebase token on the callback |
| `VERIFY_PING_HOUR_UTC` | `12` | Hour of the daily unverified ping |
| `VERIFY_FIREBASE_PROJECT_ID`, `VERIFY_FIREBASE_API_KEY` | built in | Verification project |
| `VERIFY_FIREBASE_CLIENT_EMAIL`, `VERIFY_FIREBASE_PRIVATE_KEY` | unset | Service account, for when public rules are closed |
| `TURNSTILE_SECRET_KEY` | unset | With it set, a callback must carry a passing captcha |
| `AUDIT_LOG` | `true` | `false` stops log writes |
| `AUDIT_LOG_RETENTION_DAYS` | `30` | Sets `expireAt` on log entries |

Secrets belong in your host's environment settings, not in the repository.

## Deployment

`render.yaml` encodes the build and start commands (`npm ci && npm run build`, then `node dist/index.js`) and a health check on `/healthz`. It prompts for secrets when the blueprint is applied.

A single instance is enough. Two instances would double the monitor and the audit writes, and Discord would see two gateways for one bot.

## Verification site

The page that produces the links is a separate static site. If you deploy your own, point `VERIFY_SITE_URL` at it and give it the same Turnstile widget and Firebase project. It calls `POST /verify/complete` with a Firebase ID token and lets the bot decide.

## Checks

```bash
npm run check-verification
npm run check-audit-log
```

Both run offline, without Discord or Firestore. They cover link signing and expiry, the callback responses, log id ordering, the write shape, filtering, paging and `/logs` rendering.

## Licence

The Plutonium License (PL) v1.0 is on the `License` branch. Bundled fonts and icons keep their own terms.
