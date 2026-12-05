# Stelena

Stelena is the Plutonium Discord bot. It runs on Render as a single Node
process (`npm ci && npm run build`, then `node dist/index.js`) that connects to
the Discord gateway **and** serves a small read-only HTTP API on `PORT`
(default `3000`). Render's health check hits `/healthz`.

Most of what the bot exposes over HTTP is the same data it publishes to Discord.
The uptime monitor is the exception: it is API-only and writes nothing to
Discord, so `GET /status` is safe to poll from dashboards and uptime monitors.

| Method | Path              | Purpose                                             |
| ------ | ----------------- | --------------------------------------------------- |
| GET    | `/status`         | Uptime monitor snapshot as JSON                     |
| WS     | `/status/ws`      | Live status stream (snapshot pushes + 1s countdown)  |
| GET    | `/online`         | Online-member counts as JSON                        |
| GET    | `/feedback/types` | The feedback categories the `/feedback` form offers |
| POST   | `/feedback`       | Submit a feedback report                            |
| POST   | `/verify/complete`| Called by the captcha site when a member passes the check |
| GET    | `/` , `/healthz`  | Liveness/readiness probe                            |

## `GET /status`

Returns the current uptime-monitor snapshot as JSON. The monitor pings every
target in its list on a fixed interval (`STATUS_INTERVAL_MS`, minimum 15s) and
recomputes the overall `level` from the results. It posts nothing to Discord —
this endpoint and the live stream below are its only outputs.

- `200` — a snapshot is available (body below).
- `503` — the first check pass has not finished yet:
  `{ "status": "starting", "message": "..." }`.

Responses are `Cache-Control: no-store`. CORS is permissive and reflects the
request `Origin`.

### Query parameters

| Name     | Values         | Effect                                                       |
| -------- | -------------- | ------------------------------------------------------------ |
| `format` | `json` (default), `text` | `text` returns a human-readable plain-text table instead of JSON. |

### Countdown to the next refresh

The two fields that answer "when does this refresh?" are:

| Field                  | Type             | Meaning                                                                  |
| ---------------------- | ---------------- | ------------------------------------------------------------------------ |
| `nextCheckAt`          | ISO 8601 or `null` | Wall-clock time of the next scheduled check pass.                      |
| `secondsUntilNextCheck` | integer or `null` | Whole seconds from *now* until `nextCheckAt` (never negative).         |

Both are `null` while a check pass is in flight: there is no scheduled next
check until the running pass finishes and reschedules itself. Clients should
treat `null` as "refreshing now" rather than "0 seconds".

The countdown is derived from the monitor's own scheduler, so it stays accurate
even when a pass is triggered early by an on-demand health check — the next
check is always scheduled relative to the completion of the last one.

### Example

```json
{
  "level": "partial",
  "label": "Partially degraded",
  "emoji": "🟠",
  "updatedAt": "2026-10-09T12:00:04.117Z",
  "startedAt": "2026-10-09T09:00:00.001Z",
  "checkSeconds": 60,
  "nextCheckAt": "2026-10-09T12:01:04.117Z",
  "secondsUntilNextCheck": 43,
  "totals": { "total": 23, "up": 22, "slow": 1, "down": 0 },
  "sources": "https://plutoniumnet.work/status.json",
  "simulation": null,
  "targets": [
    {
      "id": "home",
      "name": "Plutonium Main Site",
      "group": "Website pages",
      "url": "https://plutoniumnet.work/",
      "status": "up",
      "httpStatus": 200,
      "responseMs": 142,
      "error": null,
      "checkedAt": "2026-10-09T12:00:03.901Z",
      "checks": 1440,
      "uptimePercent": 99.93
    }
  ]
}
```

### Top-level fields

| Field                  | Type            | Meaning                                                                          |
| ---------------------- | --------------- | -------------------------------------------------------------------------------- |
| `level`                | string          | Overall health: `operational`, `partial`, `major`, or `unknown`.                 |
| `label`                | string          | Human-readable level.                                                            |
| `emoji`                | string          | Emoji for the level (⚪ when unknown).                                           |
| `updatedAt`            | ISO 8601         | When the most recent check pass finished.                                        |
| `startedAt`            | ISO 8601         | When the monitor started in this process.                                        |
| `checkSeconds`         | integer          | Seconds between scheduled passes (the configured interval).                      |
| `nextCheckAt`          | ISO 8601 / `null` | Next scheduled pass time (see countdown above).                                 |
| `secondsUntilNextCheck` | integer / `null` | Seconds until the next pass.                                                    |
| `totals`               | object           | `{ total, up, slow, down }` across all targets.                                  |
| `sources`              | string           | Where the target list was loaded from (`STATUS_TARGETS_URL` or the local file).  |
| `simulation`           | object or `null` | Present while an operator is simulating a state; `null` during real checks.      |
| `targets`              | array            | One entry per pinged target (below).                                             |

### Target fields

| Field           | Type              | Meaning                                                                   |
| --------------- | ----------------- | ------------------------------------------------------------------------- |
| `id`, `name`    | string            | Stable id and display name from the target list.                          |
| `group`         | string            | Grouping label from the target list, kept for clients to section results.  |
| `url`           | string            | The URL that was pinged.                                                  |
| `status`        | string            | `up`, `slow`, or `down`.                                                  |
| `httpStatus`    | integer or `null` | HTTP status code, `null` if the request never completed.                  |
| `responseMs`    | integer           | Round-trip time in milliseconds.                                          |
| `error`         | string or `null`  | Failure reason when `down` (e.g. `"HTTP 503"`, `"unreachable (ENOTFOUND)"`). |
| `checkedAt`     | ISO 8601          | When this individual target was last checked.                             |
| `checks`        | integer           | Total passes recorded for this target since the process started.          |
| `uptimePercent` | number or `null`  | Percent of recorded passes that were `up` or `slow`; `null` before the first. |

Any answer below HTTP 500 counts as reachable, so a `401` from an auth-gated
endpoint is reported `up`. A target is `slow` when it answers but takes longer
than its `slowMs` threshold (default 2500 ms).

### Simulation

While `/simstatus` is active the payload includes:

```json
"simulation": {
  "level": "down",
  "label": "down",
  "startedAt": "2026-10-09T12:00:00.000Z",
  "endsAt": "2026-10-09T12:01:00.000Z",
  "secondsLeft": 42,
  "startedBy": "123456789012345678"
}
```

`targets` still reflect the last **real** results, so render the simulated
level from this block and leave `targets` as they are — the real checks never
stop while a rehearsal is running, they are just reported as simulated.

### Plain-text mode

`GET /status?format=text` returns `text/plain`, one header line followed by one
line per target, for quick `curl`s and shell scripts:

```
🟢 All systems operational  (22 up, 1 slow, 0 down)
next check in 43s
up    Plutonium Main Site           142ms
slow  Compaxy US East 1             3200ms · slow
```

## `WS /status/ws`

A live, read-only WebSocket feed of the same snapshot as `GET /status`. Connect
with `ws://` or `wss://` on the same host and port as the HTTP API. There is no
authentication and nothing to send — the server pushes frames as they happen.

The stream is what makes a dashboard update live: instead of re-fetching
`/status` on a timer, subscribe once and let the server tell you when a check
pass lands and how long is left until the next one.

### Frames

Every frame is a JSON object with a `type` and a `sentAt` ISO timestamp.

| `type`      | When                                  | Payload                                                    |
| ----------- | ------------------------------------- | ---------------------------------------------------------- |
| `snapshot`  | On connect, and when a pass completes | `data` is the full object from `GET /status`               |
| `tick`      | Once a second between passes          | `data` is the full snapshot too (countdown recomputed)     |
| `starting`  | On connect before the first pass      | `message` only; keep waiting for the first `snapshot`       |

`tick` frames carry the whole snapshot (so `data.secondsUntilNextCheck` is
recomputed every second) rather than the world's smallest delta, so a client can
treat every `snapshot`/`tick` frame as a complete current view. Expect roughly
one frame per second per client.

### Example

```js
const ws = new WebSocket("wss://stelena.plutoniumnet.work/status/ws");
ws.onmessage = (event) => {
  const frame = JSON.parse(event.data);
  if (frame.type === "starting") return;
  const status = frame.data;
  // frame.type is "snapshot" on a fresh pass, "tick" for the per-second countdown
  render(status.level, status.totals, status.secondsUntilNextCheck);
};
// let the browser reconnect for you
ws.onclose = () => setTimeout(reconnect, 2000);
```

```bash
# watch the raw frames with any ws client, e.g. websocat
websocat ws://localhost:3000/status/ws
```

### Notes

- Upgrades on any other path are rejected.
- The stream is idle-cheap: with no subscribers attached, no frames are produced.
- Frames are sent to all subscribers in step, so a dashboard and a bot can watch
  the same feed.

## `GET /online`

Online-member counts, cached up to 30 seconds. `format=text` returns just the
number followed by a newline.

```json
{
  "online": 87,
  "guilds": 3,
  "updatedAt": "2026-10-09T12:00:00.000Z",
  "perGuild": [{ "id": "…", "name": "…", "online": 60, "members": 900 }]
}
```

## `GET /feedback/types`

The categories offered by the feedback form, each with the extra fields it asks
for. Cached for 5 minutes.

```json
{
  "types": [
    {
      "id": "bug",
      "label": "Bug report",
      "emoji": "🐞",
      "blurb": "Something is broken, slow, crashes, or behaves unexpectedly.",
      "extras": [
        { "id": "severity", "label": "Severity", "kind": "select", "required": true, "options": ["cosmetic", "minor", "major"] }
      ]
    }
  ]
}
```

## `POST /feedback`

Accepts a JSON body and files the report in the feedback channel. Responds with
`{ "ok": true }` on success; errors return a JSON `{ "ok": false, "error": … }`.

## Command access

Every slash command requires the role `1561414520566714389`. The check runs in
the interaction dispatcher (`src/events/index.js`) before a command's handler is
called, so it covers all of them — including `/help` and `/ping` — and a newly
added command is protected without touching it.

A member without the role gets an ephemeral "you need this role" reply and the
command never runs; autocomplete for gated commands returns no choices. In a DM
there is no member role, so commands are refused there too. Panel buttons are
not commands and are unaffected.

The role id is deliberately hardcoded: it is one gate for the whole dispatcher,
not a per-deployment setting.

## Servers and invites

`/servers` lists every server the bot is in, biggest first, 10 per page. Each
entry shows the name and id, member count, owner, whether the bot can create an
invite there (`yes`, `no`, or `unknown` when Discord has not sent the member
cache yet) and when it joined. It reads the gateway cache only, so the reply is
immediate, and it is ephemeral.

`/invite` creates an invite for any server the bot is in, even ones the caller
is not a member of:

```
/invite server:<name>                  first channel the bot can invite from
/invite server:<name> channel:#general  a specific channel
```

Both options autocomplete from the bot's cache, because a slash command can only
resolve channels inside the server it runs in. Invites never expire, have no use
limit, and get a fresh code each time. The reply is ephemeral and names the
server and channel.

Creating an invite needs **View Channel** and **Create Instant Invite** in the
target channel. Missing permissions, a deleted channel or a departed server are
reported as such instead of a generic failure. `/servers` uses the same
permission check, so its `invites:` column predicts whether `/invite` will work.

Both commands are covered by the dispatcher's role gate.

`/leave server:<id>` makes the bot leave a server by id. It is immediate and
unconfirmed, so the id is the confirmation: it must be 15-20 digits, and the
server the command is run in is refused so the reply always has somewhere to
land. Any other server the bot is in can be left, including the main one if the
command is run from somewhere else, and rejoining needs a fresh invite. Failures
(not in that server, no access, already gone) are reported rather than swallowed.

## Activity log

Everything the bot does is appended to `botLogs` in the verification Firestore
project, and `/logs` reads it back:

```
/logs                                  newest 10 entries
/logs category:verify                  one kind of event (autocomplete lists them)
/logs user:@someone page:2 limit:25    one member, second page, 25 per page
```

Replies are ephemeral. The footer says how many entries matched and how many
were scanned; the scan is capped so one command can never read a runaway
collection.

**What is logged.** Commands are captured once, centrally, in the interaction
dispatcher: name, options, actor, guild, channel, outcome (`ok`, `denied` for the
role gate, `error` with the message) and duration. A new command is therefore
logged without touching it. Beyond that, every action is logged at the point it
acts: panel buttons, member joins and role grants, welcome messages, verification
links issued and members verified, panel-channel message cleanup, announcements
role changes, icon rotation, theme recolours, bot-avatar syncs, command
registration, status passes and simulations, the daily Unverified ping, presence
ticks, guild joins/leaves, client errors and shard disconnects.

The two background tickers (presence every 30s, status every 60s) each write one
entry per tick — roughly 4.5k writes/day, inside Firestore's free 20k/day but a
running cost to be aware of. `AUDIT_LOG=false` turns the log off entirely.

**Storage shape.** One document per event:

| Path                     | Fields                                                                                  |
| ------------------------ | --------------------------------------------------------------------------------------- |
| `botLogs/{id}`           | `at`, `expireAt`, `category`, `action`, `status`, `detail`, `actorId`, `actorTag`, `guildId`, `guildName`, `channelId`, `durationMs` |

Document ids are an inverted, zero-padded millisecond timestamp plus a random
suffix. The REST list method returns documents sorted by id, so newest-first
reads need no field index and no query language; `/logs` walks the first pages
and filters in code. Writes are queued, capped and fire-and-forget: an
unreachable database drops entries with one warning rather than delaying the
action being logged, and the queue is bounded so a burst cannot grow it forever.

**Retention.** `expireAt` is a real Firestore timestamp, so it is deleted by a
one-time **TTL policy** on `botLogs.expireAt` in the Firebase console (Firestore
→ Time-to-live). The bot deletes nothing itself.

Writes need the same access as the rest of the verification storage: the
service-account pair bypasses rules, while the public API key only works while
the rules allow writes to `botLogs`. A failed write is logged once to the console
and then dropped.

| Variable                     | Default | Notes                                              |
| ---------------------------- | ------- | -------------------------------------------------- |
| `AUDIT_LOG`                  | `true`  | `false` stops all writes; `/logs` says so           |
| `AUDIT_LOG_RETENTION_DAYS`   | `30`    | Sets `expireAt`; the TTL policy does the deleting   |

`npm run check-audit-log` runs the offline checks: id ordering, the write shape
(including the typed TTL), filtering, paging, failure handling, and `/logs`
rendering — no Discord and no Firestore.

## Verification

`/panelchannel setup` turns the channel it runs in into the verification panel
channel: one panel message with a single button, and every other message posted
there is deleted automatically. Clicking the button replies (privately) with a
personal link to the captcha site owned by that member, signed with
`VERIFY_TOKEN_SECRET`. Links expire after 15 minutes and work exactly once.

New members get the `Unverified` role on join, and the role is pinged once a day
at `VERIFY_PING_HOUR_UTC`. Both the role and the pinging stop for anyone who
passes the check, who instead picks up the verified role.

| Command        | Subcommand | Who            |
| -------------- | ---------- | -------------- |
| `/panelchannel`| `setup`    | Manage Server  |
| `/panelchannel`| `repost`   | Manage Server  |
| `/panelchannel`| `disable`  | Manage Server  |
| `/unverified`  | `grant`    | Manage Roles   |
| `/verified`    | *(none)*   | Manage Server  |

`/verified` replies privately with the roster of members who passed the check,
25 per page (the optional `page` option walks the rest), newest first. It reads
the `verifiedUsers` records rather than the role, so it answers "who earned
access in this server" and a role added or removed by hand does not change it.
Records are scoped to the guild that ran the command; `verifiedUsers` documents
without a `guildId` are left out.

The bot needs **View Channel**, **Send Messages**, **Manage Messages** and
**Read Message History** in the panel channel, **Manage Roles** with its own role
above both verification roles, and the `GuildMessages` intent. It does *not* need
the privileged Message Content intent: deleting a message only needs its id,
channel and author.

An example of the page that produces these links lives in `example/` — static
files, no build step, meant for `verify.plutoniumnet.work`. See
[example/README.md](example/README.md). When `TURNSTILE_SECRET_KEY` is set, the
completion request must also carry a passing Cloudflare Turnstile token in
`captchaToken`; the bot verifies it itself, before it touches the link, so the
page cannot skip the human check.

### `POST /verify/complete`

Called by the captcha site once someone passes the check. The site never says
who to verify — that comes from the signed link token alone.

```http
POST /verify/complete
Authorization: Bearer <Firebase ID token>   # or: X-Verify-Secret: <VERIFY_CALLBACK_SECRET>
Content-Type: application/json

{ "token": "<the t= value from the link>", "captchaToken": "<Turnstile token, required when the captcha is on>" }
```

`200 { "ok": true, "verified": true }` on success. Otherwise:

| Status | `error`                                            | Meaning                                                                                       |
| ------ | -------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `401`  | `unauthorized`                                     | No valid Firebase ID token or callback secret                                                 |
| `403`  | `captcha_failed`                                   | The Turnstile check didn't pass (only when `TURNSTILE_SECRET_KEY` is set)                      |
| `404`  | `invalid_token`                                    | Malformed, forged, unknown or wrong-guild link                                                |
| `410`  | `expired`                                          | Link older than 15 minutes — click the panel button for a fresh one                            |
| `409`  | `already_used`                                     | Consumed already, or lost the race to a concurrent request                                    |
| `502`  | `role_failed`, `missing_permissions`, `member_missing` | The check passed but the roles didn't apply; the link is released so it can be retried     |
| `503`  | `storage`, `not_configured`                        | Firestore unreachable, or the bot has no `VERIFY_TOKEN_SECRET`                                |

The Firebase ID token proves a real caller, not an identity: the member is taken
from the link token, so the page may authenticate anonymously.

### Verification storage

| Path                        | Contents                                                            |
| --------------------------- | ------------------------------------------------------------------- |
| `state/verification`        | `panelChannelId`, `panelMessageId`, `pingMessageId`, `lastPingDate`  |
| `verifyLinks/{sha256(token)}` | `userId`, `guildId`, `createdAt`, `expiresAt`, `used`              |
| `verifiedUsers/{userId}`    | `verifiedAt`, `method`, `guildId`                                    |

Firestore project `stelenaondiscord`, reached over the REST API: with
`VERIFY_FIREBASE_CLIENT_EMAIL` + `VERIFY_FIREBASE_PRIVATE_KEY` set it uses that
service account, otherwise the project's public web API key. Only the SHA-256 of
each link token is stored, so even a leaked database holds no usable link.

**The rules should still deny all client access to those three paths.** While
they allow public read and write, anyone can read who is verified and rewrite
the panel state (they cannot forge a link or grant themselves a role — both are
decided by the bot) . The service-account pair is what lets the rules be locked
down without breaking the bot.

### Verification configuration

| Variable                      | Default                             | Notes                                                   |
| ----------------------------- | ----------------------------------- | ------------------------------------------------------- |
| `VERIFY_ROLE_ID`              | `1447166833592635536`               | Granted after a pass                                     |
| `UNVERIFIED_ROLE_ID`          | `1560456532708167710`               | Given on join, removed after a pass                      |
| `VERIFY_SITE_URL`             | `https://verify.plutoniumnet.work` | Links become `<this>?t=<token>`                          |
| `VERIFY_PING_HOUR_UTC`        | `12`                                | Hour of the daily ping                                   |
| `VERIFY_FIREBASE_PROJECT_ID`  | `stelenaondiscord`                  | Separate from the feedback project                       |
| `VERIFY_FIREBASE_API_KEY`     | the site's public web key           | Not a secret; only works while the rules allow it        |
| `VERIFY_TOKEN_SECRET`         | *(secret, required)*                | Signs links; without it the panel reports not configured  |
| `VERIFY_CALLBACK_SECRET`      | *(secret, optional)*                | Accepted as `X-Verify-Secret`; without it only ID tokens  |
| `TURNSTILE_SECRET_KEY`        | *(secret, optional)*                | With it set, every completion must carry a fresh passing captcha |
| `VERIFY_FIREBASE_CLIENT_EMAIL`| *(secret, optional)*                | Service-account email                                    |
| `VERIFY_FIREBASE_PRIVATE_KEY` | *(secret, optional)*                | Service-account key (PEM, `\n` escapes are handled)      |

`npm run check-verification` runs the offline smoke checks for all of the above
without touching Discord or Firestore.

## `GET /` and `GET /healthz`

Readiness probe for Render. Returns `200` with `{ "status": "ok", … }` once the
Discord client is ready, or `503` with `{ "status": "starting" }` before login.

```json
{
  "status": "ok",
  "bot": "Stelena#1234",
  "uptimeSeconds": 3600,
  "lastIconChange": "2026-10-09T06:00:00.000Z"
}
```

## Configuration

Relevant environment variables (see `render.yaml` for the deployed values):

| Variable                  | Purpose                                                              |
| ------------------------- | ------------------------------------------------------------------- |
| `PORT`                    | HTTP port (Render sets this; defaults to `3000`).                    |
| `STATUS_MONITOR`          | `false` disables the uptime monitor and `/status`.                   |
| `STATUS_INTERVAL_MS`      | Milliseconds between check passes (floor of 15000).                  |
| `STATUS_TARGETS_URL`      | JSON list of ping targets (falls back to the local `status.json`).   |
| `STATUS_TARGETS_FILE`     | Local JSON list used when the URL is unavailable.                    |

## Development

```bash
npm ci
npm run dev        # run from src/
npm run build      # copies src/ to dist/
npm start          # run the built bot
npm run check-verification   # offline smoke checks for the verification system
npm run check-audit-log      # offline smoke checks for the activity log and /logs
```
