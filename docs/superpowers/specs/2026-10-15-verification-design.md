# Verification system — design

**Date:** 2026-10-15
**Status:** approved in chat, awaiting spec review
**Topic:** captcha-backed member verification for Stelena

## Goal

A `/panelchannel` command turns the channel it runs in into a locked-down
verification panel: one panel message (not pinned) with a button that hands each
member a unique, expiring link to a captcha site. Until they pass it they sit
behind an `Unverified` role, get pinged once a day, and cannot talk in the panel
channel — every human message there is deleted.

The captcha site itself is out of scope for this spec. This spec fixes the bot
side *and* the interface the site will call, so the site can be built against a
stable contract.

## Decisions (agreed in chat)

| Question | Decision |
| --- | --- |
| Remember the panel channel | Firestore (project `stelenaondiscord`), not env or local disk |
| Firestore access | REST, zero new dependencies, public web API key |
| Button → link | Custom-id button; ephemeral reply with a one-off signed link |
| Link target | `VERIFY_SITE_URL`, default `https://verify.plutoniumnet.work` |
| Callback endpoint | Built now: `POST /verify/complete` |
| Callback auth | Firebase ID token **or** `X-Verify-Secret`, whichever the site uses |
| Role on success | Grant `1447166833592635536`, remove `1560456532708167710` |
| Stray messages | Delete silently; keep panel and bot messages |
| `/panelchannel` re-run elsewhere | Move the panel: delete the old one, enforce the new channel |
| Pin the panel | No |
| Link lifetime | 15 minutes, single use |
| Stored data | Panel state, ping bookkeeping, verified records, pending links |
| Daily ping | 12:00 UTC, delete the previous ping first, post even when the role is empty |
| Ping contents | Mention the role with a nudge toward the panel above |
| Bulk Unverified grant | Separate `/unverified` command |
| Join behaviour | Add `Unverified` by default, mention the panel in the welcome |
| Smoke script | Kept in the repo |

## Non-goals

- The captcha page, its hosting, and its Firebase Auth sign-in.
- Firestore security rules themselves (see Security for what they must be).
- Any change to role hierarchy. The bot's role must sit above `Unverified` and
  the verified role, which is an operator task.

## Architecture

Six new modules, each with one job, plus small edits to existing files.

| Unit | Purpose | Depends on |
| --- | --- | --- |
| `src/lib/firestore.js` | Transport only: auth, `GET`/`PATCH`/`commit`, typed-value codec | `node:crypto`, `fetch` |
| `src/lib/verify-store.js` | The documents we keep: panel state, links, verified users | `firestore.js` |
| `src/lib/verification.js` | Panel build, token mint/verify, button clicks, role changes, message-enforcement decision | `verify-store.js`, `config.js` |
| `src/lib/verification-loop.js` | The daily ping ticker, plus a pure `shouldPing(now, lastPingDate, hour)` decision the smoke script can test | `verification.js` |
| `src/lib/verification-api.js` | `handleVerifyCompleteRequest(req, res, client)` | `verification.js` |
| `src/commands/panelchannel.js`, `src/commands/unverified.js` | The two commands | `verification.js` |

Edited: `src/lib/config.js` (new vars), `src/events/index.js` (message,
button, member-add routing), `src/index.js` (start the loop), `src/health.js`
(route the POST), `src/commands/index.js` (register the commands),
`src/lib/welcome.js` (verification line), `src/lib/verify.js` (one new exported
helper), `render.yaml` and `README.md`.

### Why `firestore.js` is separate from `verify-store.js`

The transport is generic and independently testable: codec round-trips and the
auth header are pure functions, so the smoke script exercises them without a
network. The store is the only place that knows what a panel state document
looks like.

## Data model (Firestore)

Project `stelenaondiscord`, default database.

| Path | Fields | Written by |
| --- | --- | --- |
| `state/verification` | `panelChannelId`, `panelMessageId`, `pingMessageId`, `lastPingDate` (`YYYY-MM-DD`), `updatedAt` | `/panelchannel`, the daily loop |
| `verifyLinks/{tokenHash}` | `userId`, `guildId`, `createdAt`, `expiresAt`, `used`, `usedAt` | button clicks, the callback |
| `verifiedUsers/{userId}` | `verifiedAt`, `method` (`captcha`) | the callback |

`tokenHash` is the SHA-256 hex of the full link token, never the token itself.
The document id *is* the hash, so consumption is a single-document lookup.

`state/verification` is created by the first `/panelchannel setup` and deleted by
`disable`. Its absence is the "not configured" state, not an error.

## Flows

### 1. `/panelchannel setup` (Manage Server)

1. Resolve the invoking channel; require View Channel, Send Messages, Manage
   Messages, and Read Message History there, and name every missing permission.
2. Read `state/verification`. If another channel is stored, fetch the old panel
   and ping messages and delete them; log what was removed.
3. Post the panel, then store the new channel, message id, and clear
   `pingMessageId`.
4. Ephemeral reply confirming the move, or that this channel was already the
   panel channel.

`repost` deletes the current panel and ping and posts a fresh panel in the
stored channel. `disable` deletes the panel and ping, then deletes the state
document; enforcement stops immediately because the stored channel is gone.

### 2. Panel button → link

The panel carries one Primary button, custom id `verify:start`.

1. Resolve the member. If they already hold the verified role, reply
   ephemerally "you are already verified" and stop.
2. Mint a token: payload `userId.guildId.expiresAtEpochSeconds.nonce`,
   base64url encoded; signature is HMAC-SHA256 over that encoded payload with
   `VERIFY_TOKEN_SECRET`. Token is `payload.signature`, both base64url.
3. Write `verifyLinks/{sha256(token)}` with a 15-minute `expiresAt`.
4. Reply ephemerally with the panel text plus
   `VERIFY_SITE_URL?t=<token>` — the only place the token ever appears in full.

Every reply is ephemeral, so a click leaves nothing behind for the enforcement
watcher to delete.

### 3. Site → `POST /verify/complete`

Request: `Authorization: Bearer <Firebase ID token>` **or** `X-Verify-Secret`,
and body `{"token": "<link token>"}`.

Verification order matters:

1. Authenticate the caller (see Security). Failure → `401`.
2. Verify the token's HMAC with `timingSafeEqual`, parse the payload, and check
   the expiry and guild. Bad signature or malformed → `404`; expired → `410`.
3. Read `verifyLinks/{tokenHash}`: missing → `404`; `used` → `409`.
4. Consume it: `PATCH used=true` with a `currentDocument.updateTime`
   precondition. A concurrent second request loses the race and gets `409`.
5. Grant the verified role and remove `Unverified` (both skipped when already
   correct), then write `verifiedUsers/{userId}`. If the role change fails,
   un-consume the link (back to `used=false`) and return `502` so the site can
   retry. The final reply lives in the panel channel, not here.

Responses: `200 {ok:true}` on success; `400` bad JSON; `401` unauthorized;
`403` captcha failed; `404` unknown link; `409` already used; `410` expired;
`502` role failed; `503` Firestore unreachable or unconfigured. The endpoint used
to share the IP rate limiter in `src/lib/feedback.js`; that was removed on
2026-10-15 because it refused members who share a connection with other members.

### 4. Join

`GuildMemberAdd` keeps sending the welcome and additionally grants `Unverified`
(bots skipped), logging failures without breaking the welcome. The welcome
content gains a second line pointing at the panel channel; when no panel channel
is configured yet, the line is omitted so no broken channel mention is posted.

### 5. Enforcement

`Events.MessageCreate` requires the `GuildMessages` intent — not privileged, and
message *content* is not needed to delete a message. In the stored panel channel
the handler deletes any message that is not the panel message, is not authored
by a bot, and is not a webhook. Deletions run with a reason string; a `50013`
(missing Manage Messages) is logged once per minute at most rather than per
message, and a deleted-message race (`10008`) is ignored.

### 6. Daily ping

`startVerificationLoop(client)` follows the existing `start*` pattern. A 60-second
unref'd interval fires when the UTC date is past `VERIFY_PING_HOUR_UTC` and
`lastPingDate` is not today. It deletes `pingMessageId` if present (a failure
just logs), posts `<@&UNVERIFIED_ROLE_ID>` with a one-line nudge and
`allowedMentions: {parse: [], roles: [id]}` so nothing else is pinged, then
stores the new message id and today's date. It posts even when nobody holds the
role.

## Interfaces

**Custom ids:** `verify:start` (panel button). Stable across restarts, like the
announcements panel.

**Token:** `base64url(userId.guildId.exp).base64url(hmacSha256)`; 15-minute
expiry; bound to one user and one guild; single use.

**Link:** `${VERIFY_SITE_URL}?t=${token}`. A trailing slash on the configured URL
is trimmed.

**Endpoint:** `POST /verify/complete` as described above. `GET /` and
`/healthz` keep working; on-demand status and rotation checks are unaffected.

## Configuration

Committed plain values (not secrets):

| Variable | Default |
| --- | --- |
| `VERIFY_ROLE_ID` | `1447166833592635536` |
| `UNVERIFIED_ROLE_ID` | `1560456532708167710` |
| `VERIFY_SITE_URL` | `https://verify.plutoniumnet.work` |
| `VERIFY_PING_HOUR_UTC` | `12` |
| `VERIFY_FIREBASE_PROJECT_ID` | `stelenaondiscord` |
| `VERIFY_FIREBASE_API_KEY` | the public web key from the site config |

Secrets (`sync: false` in `render.yaml`):

| Variable | Purpose |
| --- | --- |
| `VERIFY_TOKEN_SECRET` | Signs links. Missing → the feature reports "not configured" instead of minting unusable links. |
| `VERIFY_CALLBACK_SECRET` | Optional shared secret; when unset only Firebase ID tokens are accepted. |
| `VERIFY_FIREBASE_CLIENT_EMAIL`, `VERIFY_FIREBASE_PRIVATE_KEY` | Optional service-account pair for the same project. |

`firestore.js` prefers the service-account pair when present (signing a JWT with
`node:crypto` and caching the OAuth token for ~55 minutes) and otherwise
authenticates with `?key=VERIFY_FIREBASE_API_KEY`. That keeps the bot working
today with open rules and working later with locked rules, without a code change.
**This pair is the only optional piece; if you would rather not carry it, say so
and I will cut it from the plan.**

The verification Firebase project is deliberately *separate* from the feedback
project (`accounting.cdn.plutoniumnet.work`); the two must not be conflated, so
`VERIFY_FIREBASE_PROJECT_ID` is its own setting.

## Failure modes

- **No Firestore at boot** — warn once and continue with in-memory state. The
  bot's other features are unaffected; the panel channel is forgotten until the
  next `/panelchannel setup`, and the log says so.
- **No `VERIFY_TOKEN_SECRET`** — button clicks reply "verification is not
  configured yet"; no partial state is written.
- **Firestore down while the callback runs** — `503`; the link stays unconsumed.
- **Role hierarchy wrong** — the callback returns `502` and the link is
  un-consumed, so a fixed hierarchy plus a retry still works.
- **Bot restarts mid-captcha** — the active link survives, because pending links
  are in Firestore and the token is validated by secret, not by process memory.
- **Panel message deleted by hand** — enforcement keeps working off the stored
  channel id; `/panelchannel repost` restores the button.

## Security

- The link token is the only thing that proves a user earned a link. Its HMAC
  secret lives only in Render, so tokens cannot be forged.
- Firestore stores **only** the SHA-256 of each token, so the world-readable
  database leaks nothing usable: the public API key cannot mint a valid token,
  and `verifyLinks` documents cannot be turned into a grant.
- Role changes are decided server-side from the token's payload; nothing the
  client sends can name a different user, guild, or role.
- Callback auth is all-or-nothing: a Firebase ID token must verify against the
  *verification* project (`aud` = `VERIFY_FIREBASE_PROJECT_ID`) using the
  shared Google key set, and a token that fails verification is rejected with
  `401` — it is never ignored the way the feedback intake ignores a bad token.
  The Firebase account is proof of a real caller, not of identity: the captcha
  page may sign in anonymously, and the Discord user is taken from the link
  token alone.
- Single use is enforced with an `updateTime` precondition, not read-then-write.
- **The rules still need to change.** With `read and write all`, anyone can read
  `verifiedUsers` (a list of Discord ids) and overwrite `state/verification` to
  grief the panel or the ping. Neither grants a role. Recommended: deny all
  client access to `state/`, `verifyLinks/`, and `verifiedUsers/`, and have the
  site's own writes come from a server function using the service-account pair
  above. The bot is unaffected either way once the pair is configured.
- The `timingSafeEqual` comparison, the captcha, and the single-use link keep
  the endpoint from being used as an oracle or a hammer. There is no per-IP
  limit: one attempt costs a captcha token and a link that expires in 15
  minutes.

## Testing

The repo has no test runner, so the smoke script is the harness.

1. `node --check` on every new and changed file.
2. `scripts/check-verification.js`, kept in the repo, covering: token
   round-trip; tampered payload and tampered signature rejected; expiry
   boundary; wrong secret and wrong guild rejected; the link URL joining with
   and without a trailing slash; the Firestore typed-value codec round-trip
   (string, int, bool, null, nested map, array); the daily-ping decision at
   before/at/after the hour and on an already-pinged day; and the consume path
   against a stubbed `fetch`, including the `409` second-consumer case.
3. Read-only Firestore probe against `stelenaondiscord` with the public key to
   confirm reachability, plus one throwaway self-test document written and
   deleted to confirm the write path end to end.
4. Checks that need your guild or credentials, which I will flag rather than
   claim: a real panel post, a real button click, a real role grant, and the
   site's callback. `/panelchannel setup` in a test channel is the fastest live
   check once the secrets are set.

## Follow-ups (not in this change)

- The captcha page and its Cloud Function, per the Firestore rules note above.
- A `GET /verify/token` validity check for the site to call before rendering the
  captcha (offered and declined for now; trivial to add later).
- Stripping `Unverified` from members who were verified before this shipped, if
  any exist.
