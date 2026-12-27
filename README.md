# Plutonium SURL

The Cloudflare Worker behind `plul.ink`, the Plutonium short link service. It is a single ES module Worker (`index.js`) that dispatches to `lib/` by path. Any response carries `Access-Control-Allow-Origin: *`, so the client on `plutoniumnet.work` can call it from any origin it serves.

This Worker holds no Firebase service account. It reaches Firestore through the `API` service binding to the existing `plutonium-api` Worker (`/surl/*`), which does the Firestore work with the project service account. Both Workers share the `SURL_KEY` secret.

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
| `/p/<id>` | GET | Paste view page (plain text, code colors are in the app) |
| `/p/<id>/raw` | GET | Paste body as plain text |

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

### Paste view

`/p/<id>` shows a paste from the pastebin on the API Worker, over the same `API` service binding. The page is plain black and white: title, id, language, visibility and version, the text in a bordered block, a raw text link and an Open in Plutonium link. Pastes that are private, deleted or unknown show "Paste not found". Expired pastes show "Paste expired". A burn paste is cleared after this read, because the API Worker applies burn on every non-owner read. The `p` code stays reserved for short links.

### Cleanup

The cron trigger `0 4 * * *` (daily, 04:00 UTC) runs `cleanupExpired`. It finds active links whose `expiresAt` has passed and clears them: `deleted: true`, `target: null`. The code stays reserved.

## Firestore

The API Worker owns the Firestore access. This Worker calls `/surl/*` on the `API` service binding with the `X-Plu-Service` header set to `SURL_KEY`. The API Worker limits that route to the two collections below.

| Collection | Fields |
| --- | --- |
| `surl_links/<code>` | `target`, `uid`, `createdAt` (ms), `expiresAt` (ms or null), `warning`, `warningByUser`, `warningByStelena`, `deleted`, `deletedAt` |
| `surl_reports/<auto>` | `kind` (`link` or `paste`), `id`, `reason`, `createdAt`, `resolved` |

## Configuration

| Name | Used for |
| --- | --- |
| `FIREBASE_PROJECT_ID` | Token check only. Not a secret; set it as a var or a secret |
| `SURL_KEY` | Shared secret with the API Worker, sent in `X-Plu-Service` on the `API` binding |
| `PLU_RATE_LIMIT` | KV binding for per-user and per-IP limits (same namespace as the API Worker) |
| `API` | Service binding to `plutonium-api` for the `/surl/*` Firestore store and the `/paste/*` paste view |
| `STELENA` | Service binding to `plutonium-api` for Stelena (`POST /ai/chat`) |
| `STELENA_URL` | Optional HTTP fallback when no binding exists, for example `https://api.plutoniumnet.work` |
| `STELENA_ENDPOINT` | Chat path on the binding, default `/ai/chat` |
| `STELENA_MODEL` | Chat model, default `openai/gpt-oss-20b` |

Set the secrets with `wrangler secret put` on both Workers:

- On `plutonium-api` (the API branch): `SURL_KEY`, plus the existing `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY`.
- On `plutonium-surl` (this branch): `SURL_KEY` and `FIREBASE_PROJECT_ID`.

`wrangler.toml` holds the route (`plul.ink/*`), the cron trigger, the KV binding and the service bindings.

## Local development

```bash
npm install
npm run dev       # wrangler dev
npm run deploy    # wrangler deploy
```

Deploys from the SURL branch.
