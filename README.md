# API Worker

`api/` is a Cloudflare Worker that the client calls for authentication, Firestore and Realtime Database access, AI, virtual machines, proxy sessions and multiplayer rooms.

| Route | Purpose |
| --- | --- |
| `/` | Landing page and endpoint index |
| `/healthz` | Component health, `200` or `503` |
| `/config`, `/auth/*`, `/firestore/*`, `/rtdb/*` | Firebase configuration, OAuth, auth and database gateways |
| `/ai` | AI chat completions |
| `/vm` | Virtual machine sessions |
| `/net` | Proxy sessions |
| `/rooms` | Game room state over Durable Objects |
| `/weather` | Geolocation and current weather for an IPv4 address |
| `/revenue` | Mirrors the test output of the site in `REVENUE_URL` |

Run it locally with Wrangler from the `api/` directory:

```bash
cd api
npx wrangler dev
```

Deploy with `npx wrangler deploy`. `api/wrangler.toml` names the Worker, its route, a KV namespace for rate limiting and the `GAME_ROOM` Durable Object.

### API configuration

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
| `GROQ_API_KEY` | AI completions |
| `HYPERBEAM_API_KEY` | Virtual machine and cloud gaming sessions |
| `PLU_RATE_LIMIT` | KV binding for per-IP limits |
| `GAME_ROOM` | Durable Object binding for rooms |
| `REVENUE_URL` | Site whose test output `GET /revenue` mirrors |

`GET /healthz` reports each group separately, so a missing key shows up as `degraded` rather than as a broken page. Secrets belong in `wrangler secret put`, never in the repository.
