# Plutonium SURL

The Cloudflare Worker behind `plul.ink`, the Plutonium short link service. It is a single ES module Worker (`index.js`) that dispatches to `lib/` by path. Any response carries `Access-Control-Allow-Origin: *`, so the client on `plutoniumnet.work` can call it from any origin it serves.

## Routes

| Route | Methods | Purpose |
| --- | --- | --- |
| `/` | GET | Small landing page |
| `/healthz` | GET | Component health, `200` when every group is set, `503` when one is not |
| `/api/links` | GET | List the caller's active links |
| `/api/links` | POST | Create a short link |
| `/api/links/<code>` | DELETE | Delete one of the caller's links |
| `/api/report` | POST | Report a link |
| `/<code>` | GET | Redirect, or show the warning page |

### Create a short link

`POST /api/links` needs a bearer Firebase ID token. The body is:

```json
{ "url": "https://example.com/page", "code": "myid", "expiresIn": "7d", "warning": false }
```

- `url` is required. It must be `http` or `https`, up to 2048 characters. A bare host gets `https://` added.
- `code` is optional. A custom code is 3 to 6 characters: `a-z`, `0-9`, `-` or `_`. Without it, a code from 3 to 6 characters is picked at random. Codes `api`, `admin`, `settings`, `s`, `p` and `about` are reserved.
- `expiresIn` is `never` (default), `1d`, `7d` or `30d`.
- `warning` asks for a warning page before the redirect.

There is a limit of 60 new links per hour per user (`PLU_RATE_LIMIT`, scope `surl-create`). A used code is never reused: deleting or expiring a link keeps its document as a marker, and the target is cleared.

### Stelena and the warning page

Every new link asks Stelena if it needs a warning page. The Worker calls `POST /ai/chat` on the `STELENA` service binding, which points at the existing `plutonium-api` Worker, and forwards the caller's bearer token so the AI rate limit applies to that user. The prompt asks for a one word answer: `YES` or `NO`.

The result is:

- `warning = true` when the user asked for a warning page, or when Stelena answers `YES`.
- `warning = false` only when the user did not ask and Stelena answers `NO`.
- If Stelena does not answer, errors, or gives no clear YES or NO, the user's own choice stands.

The warning page shows the full target URL as text, a **Continue** button, and a **Report this link** button. The report posts to `/api/report` with `{ "kind": "link", "id": "<code>", "reason": "..." }`, rate limited to 20 reports per hour per IP.

### Cleanup

The cron trigger `0 4 * * *` (daily, 04:00 UTC) runs `cleanupExpired`. It finds active links whose `expiresAt` has passed and clears them: `deleted: true`, `target: null`. The code stays reserved.

## Firestore

All access uses the project service account (`FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`) through the Firestore REST API, so security rules stay closed to browsers.

| Collection | Fields |
| --- | --- |
| `surl_links/<code>` | `target`, `uid`, `createdAt` (ms), `expiresAt` (ms or null), `warning`, `warningByUser`, `warningByStelena`, `deleted`, `deletedAt` |
| `surl_reports/<auto>` | `kind` (`link` or `paste`), `id`, `reason`, `createdAt`, `resolved` |

## Configuration

| Name | Used for |
| --- | --- |
| `FIREBASE_PROJECT_ID` | Token check and Firestore path |
| `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Service account for Firestore |
| `PLU_RATE_LIMIT` | KV binding for per-user and per-IP limits (same namespace as the API Worker) |
| `STELENA` | Service binding to the existing `plutonium-api` Worker (`POST /ai/chat`) |
| `STELENA_URL` | Optional HTTP fallback when no binding exists, for example `https://api.plutoniumnet.work` |
| `STELENA_ENDPOINT` | Chat path on the binding, default `/ai/chat` |
| `STELENA_MODEL` | Chat model, default `openai/gpt-oss-20b` |

Set the secrets with `wrangler secret put`. `wrangler.toml` holds the route (`plul.ink/*`), the cron trigger, the KV binding and the service binding.

## Local development

```bash
npm install
npm run dev       # wrangler dev
npm run deploy    # wrangler deploy
```
