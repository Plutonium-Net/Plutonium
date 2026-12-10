# Plutonium

A browser-style web platform that runs in a tab. It has its own tab strip, address bar and history, and it brings games, a web proxy, an AI assistant, media, cloud gaming, virtual machines and a Minecraft client into one window. Accounts sync preferences and supported data through Firebase.

This branch holds the client. The Worker it calls lives on the `API` branch and deploys separately to `api.plutoniumnet.work`.

## Requirements

- Bun 1.2 or newer, or Node.js 20 or newer
- A modern browser with service worker support for the proxy engines

## Run it

```bash
bun install
bun run dev -- --host 127.0.0.1
```

The dev server prints its address, normally `http://127.0.0.1:5173`. A production build:

```bash
bun run build
bun run preview
```

`npm install` and `npm run dev` work the same way; `bun.lock` is committed, and `package-lock.json` is kept for the npm path.

To work against a local Worker instead of the deployed one, start it from a checkout of the `API` branch and point the client at it:

```bash
VITE_SOUNDBOARD_API=http://127.0.0.1:8787/soundboard \
VITE_LYRICS_API=http://127.0.0.1:8787/lyrics \
VITE_ROOMS_API=http://127.0.0.1:8787 \
bun run dev -- --host 127.0.0.1
```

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
| Playables | Chess, checkers, connect four and battleship, with online rooms through the API |
| Internet | Proxied browsing through the Compaxy engines and a search server picker |
| AI | Stelena chat and voice mode, streamed from the API |
| Media | Film, series and anime catalogue |
| Music | Search, queue and playback through the API, with word-synced karaoke lyrics |
| Radio | Live stations, now-playing metadata and a mini player |
| Sounds | A soundboard on the myinstants catalogue, with layering playback and an endless grid |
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

## Music and lyrics

Audio streams come through the API (`/music/api/music/stream`), which keeps the upstream instance address out of the browser. Lyrics come through the API too: `GET /lyrics` asks SyncLRC for word-timed karaoke LRC and LRCLIB for line-synced and plain text, returns both, and caches the result at the edge for a day.

The karaoke view is shared by the music page and the strip on the home screen. It reads per-word timestamps, spreads each word's letters across the gap to the next word, leads the clock by 0.2 seconds, and can be scrolled by hand. Clicking a line seeks the track to that line and recentres the view. Tracks without word timings fall back to line timings, then to plain text.

## Configuration

Every service address has a build-time override. The defaults point at the deployed Worker.

| Variable | Default | Used for |
| --- | --- | --- |
| `VITE_MUSIC_API` | `https://api.plutoniumnet.work/music` | Music search, browse, stream and artwork |
| `VITE_LYRICS_API` | `https://api.plutoniumnet.work/lyrics` | Word-synced and line-synced lyrics |
| `VITE_SOUNDBOARD_API` | `https://api.plutoniumnet.work/soundboard` | Sound catalogue, audio and the one pad button every pad wears |
| `VITE_ROOMS_API` | `https://api.plutoniumnet.work` | Online playable rooms |
| `VITE_DROP_SERVERS` | the built-in list | Comma separated file transfer relays |

## Project layout

```
src/          React client
public/       Static assets, proxy runtime and brand icons
scripts/      Build, icon, extension and publish scripts
firebase/     Firestore rules and indexes
build/        Packaging helpers for the single-file and CDN output
index.html    App entry
download.html Single-file download page
```

## Deployment

1. `bun run build`.
2. Upload `dist/` to your static host. Cloudflare Pages works well, since the API already lives on Cloudflare.
3. Deploy the Worker from a checkout of the `API` branch, then set the `VITE_` variables above if it does not live at `api.plutoniumnet.work`.
4. Apply `firebase/firestore.rules` and the indexes in `firebase/firestore.indexes.json` if you run your own Firebase project.

The app expects to be served from the root of its origin. It registers service workers at `/sw.js` (scope `/`) and `/runtimev2/sw.js` (scope `/runtimev2/`), so a subdirectory deployment needs those scopes changed.

## Single-file builds

`SINGLEFILE.md` documents the CDN layout, the download wrappers and the publish script. The short version: `public/client.html` loads a published build from jsDelivr, and `bun run publish:single` writes a new build to the `Singlefile` branch.

## Branches

This repository keeps the client on `Plutonium`, the Cloudflare Worker on `API`, published single-file builds on `Singlefile` and the licence text on `License`. The supporting services (proxy, Wisp, radio API, cloud gaming API, Discord bot, status page and verification site) live on their own branches. Pick the branch that matches what you are working on; they are not designed to be merged into one tree.

## Licence

Plutonium License (PL) v1.0. The full text is on the `License` branch. Commercial use and incorporating source into another project need written permission.
