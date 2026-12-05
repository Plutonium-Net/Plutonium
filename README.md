# Plutonium

A browser-style web platform that runs in a tab: its own tabs, address bar and history, with games, a web proxy, an AI assistant, media, cloud gaming, virtual machines and a Minecraft client in one window. Accounts sync supported settings through Firebase.

This branch carries the same Vite and React client as the `Plutonium` branch, which is the repository's default. The API it calls lives in `api/` and deploys as a separate Cloudflare Worker.

## Requirements

- Node.js 20 or newer, or Bun 1.2 or newer
- A modern browser with service worker support for the proxy engines

## Run it

```bash
npm install
npm run dev
```

The dev server prints its address, normally `http://localhost:5173`. For a production build:

```bash
npm run build
npm run preview
```

`bun.lock` is committed, so `bun install` and `bun run dev` work as well.

## Scripts

| Script | What it does |
| --- | --- |
| `dev` | Vite dev server |
| `build` | Production build into `dist/` |
| `preview` | Serve the built output |
| `typecheck` | `tsc --noEmit` |
| `build:single` | One self-contained HTML file in `dist-single/` |
| `build:cdn` | `app.js`, `app.css` and `payload.json` for the CDN build |
| `build:pages` | Site build by default; `build:pages download` writes the wrappers to `dist-download/` |
| `build:icons` | Extension icons |
| `pack:extension` | Package the browser extension |
| `publish:single` | Build, push and purge the CDN build |

`publish:single` needs GitHub App credentials; `build:cdn` does not. `SINGLEFILE.md` describes them.

## What is in the app

| Surface | What it does |
| --- | --- |
| Browser shell | Tabs, address bar, history, pins, new-tab page |
| Games | The GCDN catalogue and Plutonium's own playables |
| Playables | Chess, checkers, connect four, battleship, minesweeper and wordle, with online rooms |
| Internet | Proxied browsing through the Compaxy engines, with a search server picker |
| AI | Stelena chat and voice mode, streamed from the API |
| Media | Film, series and anime catalogue |
| Radio | Live stations, now-playing metadata and a mini player |
| Cloud gaming | Session based game streaming over WebRTC |
| Virtual machines | Streamed browser desktops |
| Minecraft | The Pluto Minecraft client in a frame |
| Clips | Recording and editing gameplay, using the Plutonium Clip extension |
| Chat | Direct messages with client-side encryption |
| File transfer | Live handoff of one file between two people |
| Account | Sign in, profile and sync of supported data |
| Customise | Themes, backgrounds, accent colour, clock and cloak |
| Performance | Performance Mode: switches that turn off heavier visual effects |

Components live in `src/components/`, shared logic in `src/lib/`, and React hooks in `src/hooks/`.

## API Worker

`api/` handles authentication, Firebase gateways, AI, virtual machines, proxy sessions and multiplayer rooms.

| Route | Purpose |
| --- | --- |
| `/` | Landing page and endpoint index |
| `/healthz` | Component health, `200` or `503` |
| `/config`, `/auth/*`, `/firestore/*`, `/rtdb/*` | Firebase configuration, OAuth, auth and database access |
| `/ai` | AI completions |
| `/vm` | Virtual machine sessions |
| `/net` | Proxy sessions |
| `/rooms` | Game room state over Durable Objects |

```bash
cd api
npx wrangler dev      # local
npx wrangler deploy   # production
```

`api/wrangler.toml` sets the Worker name, its route, the rate limit KV namespace and the `GAME_ROOM` Durable Object.

| Name | Used for |
| --- | --- |
| `FIREBASE_API_KEY`, `FIREBASE_PROJECT_ID` | Project access and token checks |
| `FIREBASE_DATABASE_URL` | Realtime Database gateway |
| `FIREBASE_APP_ID`, `FIREBASE_MESSAGING_SENDER_ID` | Firebase app identity |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub sign in |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign in |
| `SITE_URL` | OAuth redirect base |
| `GROQ_API_KEY` | AI completions |
| `HYPERBEAM_API_KEY` | Virtual machine and cloud gaming sessions |

`GET /healthz` reports each group separately, so a missing key shows as `degraded` instead of as a blank page. Put secrets in `wrangler secret put`.

## Layout

```
api/          Cloudflare Worker
firebase/     Firestore rules and indexes
public/       Static assets, proxy runtime, icons
scripts/      Build, icon, extension and publish scripts
src/          React client
index.html    App entry
download.html Single-file download page
```

## Deployment

1. `npm run build`.
2. Upload `dist/` to a static host. Cloudflare Pages fits, since the API is on Cloudflare.
3. Deploy `api/` and point the client at its URL.
4. Apply `firebase/firestore.rules` and `firebase/firestore.indexes.json` if you run your own Firebase project.

Serve the app from the root of its origin. It registers service workers at `/sw.js` (scope `/`) and `/runtimev2/sw.js` (scope `/runtimev2/`), so a subdirectory deploy needs those scopes changed.

The two log files (`*.log`) and screenshots in this branch are local artefacts from development. They are not used by the build and can be deleted.

## Branches

The client lives on `main` and `Plutonium`, published builds live on `Singlefile`, and the supporting services have their own branches: Compaxy and CF-Compaxy for the proxy, Wisp and CF-Wisp for the transport, RAPI for radio, CGAPI for cloud gaming, Stelena for the bot, Status for the status page, Verify for the verification site, pTransfer for file handoff, GCDN for the game catalogue, About for the about page, MC-Client for the Minecraft client and License for the licence text.

## Licence

Plutonium License (PL) v1.0, on the `License` branch. Commercial use and copying source into another project need written permission.
