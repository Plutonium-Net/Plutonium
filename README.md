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
