# Plutonium ROUNDS

ROUNDS in a browser tab, fully self-hosted. The WebGL build loads from `client/`, and every Photon socket goes to the plain Node server in `server/`. Photon Cloud is not used, and both services have no packages.

This folder also holds `RL/`, a local clone of an unofficial Rocket League web port with its own Node server. See [RL (Rocket League web port)](#rl-rocket-league-web-port) below.

The client is in `client/`, the game server in `server/`, and the region router in `orchestrator/`. One region needs only the first two.

## Requirements

- Node.js 18 or newer, for the server only
- A static host for the client, or the server itself
- A browser with WebGL

## Run it

```bash
node server/server.js
```

The server reads the page from `client/` and prints its addresses:

```
ROUNDS server page: http://127.0.0.1:8124/
ROUNDS game page: http://127.0.0.1:8124/rounds
Photon server (protocol 1.8): ws://127.0.0.1:8124/photon
```

The root is a status page: the title, one line about the server, and four health rows. The game page is at `/rounds`. Open `http://127.0.0.1:8124/rounds` in two windows, set a name in each, then host a room in one and join with the code in the other. Another port:

```bash
PORT=3000 node server/server.js
```

## Regions and the orchestrator

The game can run in five places. Each one is a full copy of `server/`.

| Code | Place | Host |
| --- | --- | --- |
| `USW` | United States West (Oregon) | `rounds-us-west.plutoniumnet.work` |
| `USE1` | United States East 1 (Virginia) | `rounds-us-east-1.plutoniumnet.work` |
| `USE2` | United States East 2 (Ohio) | `rounds-us-east-2.plutoniumnet.work` |
| `EU` | Europe (Frankfurt) | `rounds-europe.plutoniumnet.work` |
| `AS` | Asia (Singapore) | `rounds-asia.plutoniumnet.work` |

The client is at `rounds.plutoniumnet.work`, and the orchestrator at `rounds-orchestrator.plutoniumnet.work`.

A region starts like this:

```
PORT=8080 REGION=EU ORCHESTRATOR=https://rounds-orchestrator.plutoniumnet.work node server.js
```

Every five seconds a region posts its room names to the orchestrator. The orchestrator is small and has no game state:

| Call | What it answers |
| --- | --- |
| `GET /` | The page: one row per region |
| `GET /status` | Health, latency and room count of each region |
| `GET /regions` | The region list, with health |
| `GET /route?rtt=USW:40,EU:190` | The best healthy region for that player |
| `GET /room/CODE` | The region that holds that room; a code with a region prefix answers at once |
| `POST /report` | A region sends its rooms here |
| `GET /health` | The orchestrator's own health |

```bash
PORT=8125 REGIONS="USW=rounds-us-west.plutoniumnet.work,EU=rounds-europe.plutoniumnet.work" node orchestrator/orchestrator.js
```

`REGIONS` replaced the list in a test. `REPORT_KEY` sets the key that a report must carry.

**Room codes name their region.** A room code is `USW-AYRAQC`: the region code, a dash, then the short code. The page adds the prefix when the game creates a room, so the code a player reads says which server holds the room. A player who types that code goes straight to that server, and the orchestrator is not asked. A code without a prefix still works: the page asks the orchestrator, and the server on that region also accepts the short code.

**How the client picks.** The page times `/health` on all five hosts when it starts, uses the fastest one, and keeps that choice for ten minutes. `?region=EU` picks by hand, and `?join=CODE` uses the region in the code, or asks the orchestrator when the code has no prefix, then connects there. When no region answers, the page falls back to `BAKED_SERVER`.

**Joining a room in another region.** The page reads two requests as they leave the game: `217` (join by code) and `226` (join by room name). The region prefix in the code or name says where the room lives. When that is another region, the page closes its socket, opens one to that region, repeats the opening frames of the session, and sends the same request again. A code without a prefix asks the orchestrator. The player sees a short wait and nothing else.

**What does not go through it.** Game traffic. The two players speak to their region directly, byte for byte. The orchestrator sees one report per region every five seconds and one lookup per new room.

**Known limits.**

- A match cannot move between regions. The room lives in one process, and the match state lives in the two browsers.
- A dead orchestrator stops the room lookup only. Quick match still works, because the page times the regions itself.

## Scripts

| Script | What it does |
| --- | --- |
| `npm start` | `node server.js` |
| `npm run build` | Syntax check of `server.js` and `protocol18.js`, no output files |

Both run from inside `server/`.

## Configuration

The server reads these variables:

| Variable | Default | Used for |
| --- | --- | --- |
| `PORT` | `8124` | The port for the page and the sockets |
| `HOST` | `127.0.0.1`, or `0.0.0.0` when `RENDER` is set | The address to bind |
| `STATUS_KEY` | `rounds-debug-2026` | The key for `/_status` |

The page reads these options in its address:

| Option | What it does |
| --- | --- |
| `?server=host:port` | Sends the sockets to another server |
| `?join=CODE` | Joins that room as soon as the game loads |
| `?photon=cloud` | Uses real Photon Cloud instead of our server |
| `?photon=capture` | Records every Photon frame in the browser console |

The page sends the sockets to the address in its own `BAKED_SERVER` line when it is not served from `localhost`. Change that line in both `client/index.html` and `client/rounds.html` when your server has another address.

## How a match runs

1. The page starts, and the loading screen downloads the build in parts from `client/__rounds_assets/`.
2. Unity starts and asks for a name. The name stays in the browser.
3. The game logs in, joins the lobby and creates a room with a code that names its region, or joins one by code.
4. Every game message goes to the server, and the server sends it to the other player in the room, byte for byte.
5. The game state stays on the two clients. The server only holds rooms and the players in them.

## What the server answers

| Operation | What it does |
| --- | --- |
| authenticate | Logs the player in, echoes the region |
| join lobby | Lists the rooms |
| create room | Makes a room and makes the caller master |
| join room | Adds a player by room name |
| join random room | Finds a room with a free seat, or makes one |
| raise event | Relays the event to the other players |
| set properties | Relays the player and room changes |
| leave | Removes the player and closes the room when it is empty |

`protocol18.js` reads and writes the binary format the game uses (Photon protocol 1.8, `GpBinaryV18`). The server depends on nothing but `http`, `fs`, `path` and `crypto`.

## Endpoints

| Path | What it does |
| --- | --- |
| `/` | The status page: title, one line and four health rows |
| `/rounds` | The game page |
| `/health` | Health as JSON: `status`, `time`, `uptime_s`, `rooms`, `players` |
| `/room/CODE` | Room lookup for invites as JSON: `name`, `players`, `maxPlayers` and `region` |
| `/photon` | The game socket |
| `/_status?key=rounds-debug-2026` | Rooms, players and the last 1500 log lines |
| `/_capture` | Takes a recorded Photon session as a `POST` |

## The two pages

The loading screen is a black page with one thin white bar, the percent, and one small grey line with the file count. It stays until the build is ready, then the game starts.

The status page at the root has the same one-column look as the RAPI, MAPI and Compaxy pages: a header, a centred title, a `Play ROUNDS` button, and four health rows (status, response time, uptime, last check). The rows ask `/health` again every 15 seconds.

When the game page runs inside a frame, it shows an Exit button in the lower left. The button asks for confirmation before it returns to Plutonium.

## Project layout

```
client/
  index.html           The game page at the site root
  rounds.html          The same page at /rounds
  __rounds_assets/     The WebGL build, in parts
  vendor/              The font and its style sheet
server/
  server.js            HTTP, WebSocket and the rooms
  protocol18.js        The binary format
  landing.js           The page at the root
  package.json         The start and build scripts
orchestrator/
  orchestrator.js      Region health, routing and the room directory
  package.json         The start and build scripts
```

## Deployment

1. Put `client/` on a static host. Upload the folder so that its contents sit at the root of the address: the page asks for `/__rounds_assets/...`.
2. Put `server/` on a host that runs Node. Use `npm start`, and let the host set `PORT`.
3. Set `BAKED_SERVER` in both pages to the server address. The sockets use `wss://` when the page is on `https://`.

Cloudflare Pages suits the client, and Render suits the server. The server holds rooms in memory, so one instance keeps every player together.

For more than one region, deploy `server/` once per place with its own `REGION` and the same `ORCHESTRATOR`. Deploy `orchestrator/` once, near the middle of the player base, and give it a hostname that does not sleep: a Cloudflare Worker with a cron trigger, or a paid instance. Its health checks keep the regions awake.

## RL (Rocket League web port)

`RL/` holds a local clone of an unofficial Rocket League web port and a Node server for it. The page loads from `client/`. Game files come from `server/cache/` first and, when a file is not there, from `https://lfs.plutoniumnet.work` (the `Plutonium-Net/Plutonium-LFS` repo, which holds all the game data in the git history). The server also runs the local matchmaking and match rooms at `/mm`.

The client is in `RL/client/` and the server in `RL/server/`. The server needs the `ws` package (`npm install` inside `RL/server/` if `node_modules` is missing) and Node.js 18 or newer for the built-in `fetch`. The game needs a browser with WebGPU (Chrome, Edge or Brave 137 or newer, with hardware acceleration on) or WebGL 2.

### Run it

```bash
cd RL/server
node server.mjs
```

Or double-click `RL/start.bat`. Both start the server on `http://127.0.0.1:8787/` and the start page opens there. The server reads the page from `client/` and prints its addresses:

```
Rocket League local clone: http://127.0.0.1:8787/
cache dir: RL/server/cache
multiplayer server: http://127.0.0.1:8787/mm (same protocol as the port's worker)
```

Pick a name and press Play. The page (with the remote asset addresses made local) is in `client/`. Every game file is either in `server/cache/` or fetched from `https://lfs.plutoniumnet.work` through the server; the browser only talks to the local server. `RL_LFS_BASE` changes the game data host, and `RL_LFS_BASE=` (empty) turns it off so a file not in cache answers 404 and logs `MISSING <path>` once. `RL_PORT` sets another port. The server binds to `127.0.0.1` only.

Game data lives in the `Plutonium-Net/Plutonium-LFS` repo, served at `https://lfs.plutoniumnet.work`. The repo root has the placeholder page `index.html`, and the data sits at the repo root as `data/`, `data-sclazy/` and `r2-gz-c22/`, so the URLs match the paths the page asks for. The repo is public and holds about 41.5 GB in 22,600 files, committed in batches of about 1.7 GB because one push to GitHub can be at most 2 GB. The `_headers` file adds CORS headers for Cloudflare Pages.

### Refill the cache

```bash
cd RL/server
node mirror.mjs
```

Run it by hand if `server/cache/` is lost or if the game should run without the LFS site: it downloads every game file into `RL/server/cache/` (about 22,600 files, about 42 GB) from `https://lfs.plutoniumnet.work` by default. `MIRROR_UPSTREAM` sets another source, for example the original host `https://pub-b14bfbc58a3a4e4cadd0d6491f2db5dd.r2.dev`. Stop it at any time and run it again; files already saved are skipped, and the final check lists anything missing. `MIRROR_CONCURRENCY` sets how many files download at once (default 8). The cache folder is ignored by git.

### Multiplayer

The server speaks the same protocol as the port's own Cloudflare worker, so the game's Play menu works with no other service:

1. Open `http://127.0.0.1:8787/` in two separate browser profiles, for example a normal window and an incognito window, so each player has its own name and save.
2. In each game, go to Play and click a 1v1, 2v2, 3v3 or 4v4 tile. When enough players search that mode, the server makes a room, the first player hosts the listen server, and the others join it.
3. Game packets go through the match room. Pages also try a direct browser-to-browser channel over WebRTC; `?rtc=0` in the address forces the relay.

| Path | What it does |
| --- | --- |
| `POST /mm/v1/hello` | Gives the player a token and a placeholder rating |
| `GET /mm/v1/ping`, `/modes`, `/ice`, `/population` | Ping, mode list, WebRTC settings, online count |
| `POST /mm/v1/result` | Accepts the score a game reports |
| `WS /mm/v1/population` | Online count for the game menu |
| `WS /mm/v1/queue?mode=...` | Matchmaking queue for one mode |
| `WS /mm/v1/room/<id>` | Room messages, slot and team setup, packet relay |

Slots alternate teams: slot 0 (the host) is blue, slot 1 orange, slot 2 blue, and so on. A room that does not start in 3 minutes expires and the players search again.

### Limits

- Only the soccar modes are enabled: casual and competitive 1v1 to 4v4, and Large Party 4v4. Hoops, Dropshot, Snow Day, Heatseeker, Spike Rush and Rumble answer "not set up on this server yet" because they need their own game-mode option.
- There is no ranking or leaderboard. Ratings and `rated` are placeholders.
- Other computers cannot join while the server binds to `127.0.0.1`. Two windows on one computer work.

### RL project layout

```
RL/
  start.bat            Starts the server and opens the page
  .gitignore           Ignores server/cache and server/node_modules
  client/
    index.html         The game page, pointed at the local server
    favicon.ico
    fonts/             Clarity City
    media/             Logo, watermark video, audio worklet
  server/
    server.mjs         HTTP, static files, local game cache, LFS fallback and /mm
    mm.mjs             Matchmaking, rooms and packet relay
    mirror.mjs         Downloads every game file into cache/ for disk-only play
    package.json       The ws dependency
    cache/             Optional local game data (about 42 GB; ignored by git)
```

The client page is a built single file with the remote worker address replaced by the local `/mm` path. The game itself is an unofficial fan port; it is not part of Plutonium.

## Licence

No licence file comes with this code. The game builds are community ports of ROUNDS and of Rocket League, and the page and server code here are ours. Add a licence before you publish this repository.
