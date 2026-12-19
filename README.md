# Plutonium v3.2

A browser-style web platform that runs in one tab. It has its own tab strip, address bar and history, and it brings games, web proxy engines, Chrome extensions, an AI assistant, media, cloud gaming, virtual machines and a Minecraft client into one window. It also has members, encrypted chat, voice calls, listen parties and file transfer. Accounts sync settings and supported data through Firebase.

The client lives on this branch. The Worker it calls lives on the `API` branch and deploys on its own to `api.plutoniumnet.work`. Cloud gaming calls the CGAPI service on the `CGAPI` branch.

## Requirements

- Bun 1.2 or newer, or Node.js 20 or newer
- A modern browser with service worker support, needed by the proxy engines
- Java 11 or newer for the Firestore rules tests (`bun run test:rules`)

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

`npm install` and `npm run dev` work the same way. `bun.lock` is committed, and `package-lock.json` is kept for the npm path.

To work against a local Worker, start one from a checkout of the `API` branch and point the client at it:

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
| `test:rules` | Firestore rules tests in the local emulator; needs Java 11 or newer |
| `build:single` | One self-contained HTML file, around 13 MB, in `dist-single/` |
| `build:cdn` | `app.js`, `app.css` and `payload.json` for the CDN build |
| `build:pages` | Site build by default. `build:pages download` writes the wrappers to `dist-download/` |
| `build:icons` | Extension icons |
| `pack:extension` | Build the browser extension package |
| `publish:single` | Build, push and purge the single-file CDN build |

`publish:single` needs the GitHub App credentials described in `SINGLEFILE.md`. The icon and extension scripts need none.

## The interface

Every page uses one flat look. The base is near black, cards and bars sit one or two steps above it, and white is used only for actions and for the current item. There is no glass and no blur. A page is a centred block of at most 1180px with a 58px search pill on top, a rail on the left and the options on the right.

Settings holds the app-wide options. The Members page holds the social privacy switches. Settings has these sections:

| Section | What it does |
| --- | --- |
| account | Photo, display name, bio, data export, AI usage and account removal. Shows when you are signed in |
| global server config | The relay regions |
| proxy engine | Which engine loads pages, and its status |
| extensions | Install, list, switch off and remove Chrome extensions |
| eco mode | Switches for effects that cost power |
| ads | Ad screens and the admin unlock |
| cloaking | The tab disguise |
| credits, legal, feedback | About, the licence text and the report form |

## What is in the app

| Surface | What it does |
| --- | --- |
| Browser shell | Tabs, address bar, back and forward, history, pins, a new-tab page |
| Smart Search | The search pill finds apps, games, music, radio, sounds and history. Slash commands run actions such as `/music`, `/radio`, `/specialty`, `/playables`, `/vm start` and `/settings` |
| Games | The GCDN catalogue plus Plutonium's own playables |
| Specialty Games | ROUNDS, Subnautica, Geometry Dash, Madalin Stunt Cars 2, Scrap Metal 3 and the Plutonium Client |
| Playables | Chess, checkers, connect four and battleship, with online rooms through the API and room invites to members |
| Internet | Proxied browsing through the engines in Settings, proxy engine, plus Hyperbeam remote sessions |
| Extensions | Chrome extensions in proxied pages, through Sapphire |
| AI | Stelena chat and voice mode, streamed from the API |
| Media | Film, series and anime catalogue |
| Music | Search, queue and playback through the API, with word-synced karaoke lyrics and listen parties |
| Radio | Live stations, now-playing metadata, a mini player and listen parties |
| Sounds | A soundboard on the myinstants catalogue, with layering playback and an endless grid |
| Cloud gaming | Session based game streaming over WebRTC |
| Virtual machines | Streamed browser desktops |
| Minecraft | The Pluto Minecraft client in a frame |
| Clips | Recording and editing captured gameplay, using the Plutonium Clip extension |
| Members | Friends, requests, a public people list, profiles with bios and rich presence |
| Chat | Direct messages with client-side encryption, encrypted files up to 10 MB, invites and push notifications |
| Phone | One-to-one voice calls through the best online voice relay, with call invites |
| Listen parties | Host a music or radio session and invite members to listen in sync |
| File transfer | Live handoff of one file between two people. Nothing is stored. Quick send sends a file to a member |
| Partners | Partner cards from markdown files, with Discord invite counts |
| Account | Sign in, profile, handle, bio, and sync of supported settings and data |

Components are in `src/components/`, shared logic in `src/lib/` and React hooks in `src/hooks/`. Settings and cached state are stored locally and, when signed in, synced to Firestore. Presence, pChat push and listen parties use Realtime Database.

## Extensions

Extensions run on the Scramjet V2 engine only. Other engines cannot host them, and the section says so when V2 is not the current engine.

- Install a `.crx` or a `.zip` from Settings, extensions. The file picker takes the real file.
- Each installed extension is listed with its name, version, size and file name, and has an on and off switch. Off keeps the files and stops the extension loading. `remove` deletes it.
- Packages stay in our own IndexedDB store (`plu_extensions`), so the list works before any proxy boots and cloud sync has whole files to send.
- With an account signed in, `cloud sync` keeps the set on Firestore, one document per 512 KB slice under `users/<uid>/extension_files/`.
- uBlock Origin ships as the default. The file is `public/extensions/ublock.crx`, it seeds once per browser, and a removed default stays removed.

Sapphire is loaded from `@x8r/sapphire` only after the Scramjet V2 controller script puts itself on the page. It fakes the `chrome.*` APIs on the proxied page, so content scripts and the extension's own background page run against sites we load. The code is in `src/lib/extensions/`: `sapphire.ts` owns the instance and the tab bindings, `store.ts` the packages, `sync.ts` the account copy and `defaults.ts` the files that ship.

## Music and lyrics

Audio streams come through the API (`/music/api/music/stream`), which keeps the upstream instance address out of the browser. Lyrics come through the API too. `GET /lyrics` asks SyncLRC for word-timed karaoke LRC and LRCLIB for line-synced and plain text, returns both, and caches the result at the edge for a day.

The karaoke view is shared by the music page and the strip on the home screen. It reads per-word timestamps, spreads each word's letters across the gap to the next word, leads the clock by 0.2 seconds, and can be scrolled by hand. A click on a line seeks the track to that line and recentres the view. Tracks without word timings fall back to line timings, then to plain text.

The music and radio pages also have a listen party button. A host controls playback and members listen in sync.

## Configuration

Every service address has a build-time override. The defaults point at the deployed Worker.

| Variable | Default | Used for |
| --- | --- | --- |
| `VITE_MUSIC_API` | `https://api.plutoniumnet.work/music` | Music search, browse, stream and artwork |
| `VITE_LYRICS_API` | `https://api.plutoniumnet.work/lyrics` | Word-synced and line-synced lyrics |
| `VITE_SOUNDBOARD_API` | `https://api.plutoniumnet.work/soundboard` | Sound catalogue, audio and the one pad button every pad wears |
| `VITE_ROOMS_API` | `https://api.plutoniumnet.work` | Online playable rooms |
| `VITE_DROP_SERVERS` | the built-in list | Comma separated file transfer relays |
| `VITE_VC_SERVERS` | the built-in list | Comma separated voice call signaling servers |

## Project layout

```
src/                 React client
  components/        One folder per surface or shared piece
  lib/               Shared logic, including lib/extensions/
  hooks/             React hooks
public/              Static assets, proxy runtime, brand icons and extensions/
scripts/             Build, icon, extension and publish scripts
firebase/            Firestore rules and indexes
build/               Packaging helpers for the single-file and CDN output
index.html           App entry
download.html        Single-file download page
```

## Deployment

1. `bun run build`.
2. Upload `dist/` to a static host. Cloudflare Pages works well, since the API already lives on Cloudflare.
3. Deploy the Worker from a checkout of the `API` branch, then set the `VITE_` variables above if it does not live at `api.plutoniumnet.work`.
4. Apply `firebase/firestore.rules` and the indexes in `firebase/firestore.indexes.json` if you run your own Firebase project.

The app expects to be served from the root of its origin. It registers service workers at `/sw.js` (scope `/`) and `/runtimev2/sw.js` (scope `/runtimev2/`), so a deployment in a subdirectory needs those scopes changed.

## Single-file builds

`SINGLEFILE.md` documents the CDN layout, the download wrappers and the publish script. The short version: `public/client.html` loads a published build from jsDelivr, and `bun run publish:single` writes a new build to the `Singlefile` branch.

## Branches

The client is on `Plutonium`, the Cloudflare Worker on `API`, the cloud gaming API on `CGAPI`, the Discord bot on `Stelena`, specialty games on `Specialty`, published single-file builds on `Singlefile` and the licence text on `License`. The supporting services (proxy, Wisp, radio API, status page and verification site) live on their own branches. Pick the branch that matches your work. They are not designed to merge into one tree.

## Licence

Plutonium License (PL) v1.0. The full text is on the `License` branch. Commercial use, and putting the source into another project, need written permission.
