# Plutonium

A browser-style web platform that runs in a tab. It has its own tab strip, address bar and history, and it brings games, a web proxy, an AI assistant, media, cloud gaming, virtual machines and a Minecraft client into one window. Accounts sync preferences and supported data through Firebase.

This branch holds the client. The API it calls lives in `api/` and deploys as a separate Cloudflare Worker.

## Requirements

- Node.js 20 or newer, or Bun 1.2 or newer
- A modern browser with service worker support for the proxy engines

## Run it

```bash
npm install
npm run dev
```

The dev server prints its address, normally `http://localhost:5173`. A production build:

```bash
npm run build
npm run preview
```

`bun install` and `bun run dev` work the same way; `bun.lock` is committed.

## Scripts

| Script | What it does |
| --- | --- |
| `dev` | Vite dev server |
| `build` | Production build into `dist/` |
| `preview` | Serve the built output locally |
| `typecheck` | `tsc --noEmit` |
| `build:single` | One self-contained HTML file, around 13 MB, in `dist-single/` |
| `build:cdn` | `app.js`, `app.css` and `payload.json` for the CDN build |
| `build:pages` | Site build by default; `build:pages download` writes the wrappers to `dist-download/` |
| `build:icons` | Extension icons |
| `pack:extension` | Build the browser extension package |
| `publish:single` | Build, push and purge the single-file CDN build |

`publish:single` needs the GitHub App credentials described in `SINGLEFILE.md`; the icon and extension scripts need none.

## What is in the app

| Surface | What it does |
| --- | --- |
| Browser shell | Tabs, address bar, back and forward, history, pins, a new-tab page |
| Games | The GCDN catalogue plus Plutonium's own playables |
| Playables | Chess, checkers, connect four, battleship, minesweeper and wordle, with online rooms |
| Internet | Proxied browsing through the Compaxy engines and a search server picker |
| AI | Stelena chat and voice mode, streamed from the API |
| Media | Film, series and anime catalogue |
| Radio | Live stations, now-playing metadata and a mini player |
| Cloud gaming | Session based game streaming over WebRTC |
| Virtual machines | Streamed browser desktops |
| Minecraft | The Pluto Minecraft client in a frame |
| Clips | Recording and editing captured gameplay, using the Plutonium Clip extension |
| Chat | Direct messages with client-side encryption |
| File transfer | Live handoff of one file between two people, nothing stored |
| Account | Sign in, profile, and sync of supported preferences and data |
| Customise | Themes, backgrounds, accent colour, clock, cloak and ads |
| Performance | Performance Mode: switches that turn off heavier visual effects |

Interface components are in `src/components/`, shared logic in `src/lib/` and React hooks in `src/hooks/`. Settings and cached state are stored locally and, when signed in, synced to Firestore.

The ad loader is not in `index.html`: it is injected at boot and left out when a signed-in account has switched ads off in Customise. That switch follows the account like the other preferences, so turning it off on one device stops the loader on the next load everywhere.

## API Worker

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

## Project layout

```
api/          Cloudflare Worker: auth, AI, VM, net and rooms
firebase/     Firestore rules and indexes
public/       Static assets, proxy runtime and brand icons
scripts/      Build, icon, extension and publish scripts
src/          React client
index.html    App entry
download.html Single-file download page
```

## Deployment

1. `npm run build`.
2. Upload `dist/` to your static host. Cloudflare Pages works well, since the API already lives on Cloudflare.
3. Deploy `api/` with Wrangler and point the client at its URL.
4. Apply `firebase/firestore.rules` and the indexes in `firebase/firestore.indexes.json` if you run your own Firebase project.

The app expects to be served from the root of its origin. It registers service workers at `/sw.js` (scope `/`) and `/runtimev2/sw.js` (scope `/runtimev2/`), so a subdirectory deployment needs those scopes changed.

## Single-file builds

`SINGLEFILE.md` documents the CDN layout, the download wrappers and the publish script. The short version: `public/client.html` loads a published build from jsDelivr, and `npm run publish:single` writes a new build to the `Singlefile` branch.

## Branches

This repository keeps the client on `main` and `Plutonium`, published builds on `Singlefile`, and the supporting services on their own branches (proxy, Wisp, radio API, cloud gaming API, Discord bot, status page and verification site). Pick the branch that matches what you are working on; they are not designed to be merged into one tree.

## Licence

Plutonium License (PL) v1.0. The full text is on the `License` branch. Commercial use and incorporating source into another project need written permission.
