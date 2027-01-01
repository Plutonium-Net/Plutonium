# Chirp party games

Partner setup guide for Party Kit and Party Network 2.4.4

[Live guide](https://chirp0.com/partners/party-games) · [Manage your page](https://chirp0.com/partners#mine) · [Fullscreen example](https://chirp0.com/Chirp-Party-Overlay-Example.zip)

## Start here

### How do you want players to join?

These are the same three choices you see in Chirp Specials. Pick one to see the steps. Changing tabs only changes the examples.

**Chirp servers**  
Show a list on your site. A shared game opens in a Chirp panel, so players need a connection to Chirp.

**Your server**  
Keep players on your domain with their existing accounts. Your server or Cloudflare Worker talks to Chirp.

**Custom API**  
Build your own lobby, game screen and chat. You can use the same server setup underneath.

> **Which one should I pick?**  
> If you want players to sign in once and play on your site, choose **Your server**. You can start with the built-in lobby and change the design later.

### Get access and download the kit

#### 1. Open your partner page

Sign in to Chirp as the page owner. Open [Partners](https://chirp0.com/partners#mine), then **My pages → Manage → Chirp Specials**. If your page is missing, ask a Chirp admin to check the owner and the approved HTTPS website.

#### 2. Request game access

Click **Request game access**. If you see **Awaiting game access review**, wait for an admin to approve the request. Once approved, you’ll see the developer kit and key controls.

#### 3. Save the key once

Click **Create server key**. Copy it to your hosting provider’s secret store as `CHIRP_PARTY_KEY`. Click **Hide** after you save it. If a key already works, keep it. Replacing it disconnects the old setup and clears listings.

Use **Download developer kit** to get `Chirp-Party-Kit.zip`. Keep the whole folder together. The guide is safe to share. Your key, cookies and sign-in details stay private.

#### Can a friend or an AI agent help?

Send the Markdown guide and tell them which option you chose, which host you use and how people sign in. You can share the original kit with the person setting up your site. Fill in real secrets yourself. Leave out your environment file and live request URLs.

**Setup request to copy**

```text
Set up Chirp Party Kit 2.4.4 in this project. Read the attached guide and the kit first. Check the existing router, sign-in code, session store and hosting setup. Tell me which files you plan to change.

Use Your server for shared matches on our domain unless I choose Chirp servers. Keep the key in server secrets. Ask me to enter it in my host's settings. Never ask me to paste it into chat. Reuse our verified sign-in and CSRF checks. Keep the game, chat, assets and sockets on the page origin. Preserve other routes.

Test one waiting player, a second player joining, the switch into the match, chat, fullscreen and reconnect. Check a second host if one is configured. Tell me what you tested and what still needs a live check. Give me a rollback plan before any production deployment.
```

### How the connection works

A player opens `https://play.example.com/party-games`. With **Your server**, the browser asks that same site for the game, files, chat and live connection. The site passes those requests to Chirp and sends the replies back. This is a reverse proxy.

Chirp still runs the shared match. Your server needs to reach it throughout the game. The kit does not make an offline copy of the game. An outside room marked as a visit can open its own host.

> **One key for all your domains**  
> You can add more HTTPS domains and subdomains to the same setup. Sign in on each one. Two players on different sites can join the same room. Each player keeps their own game frame on the site they opened.

## Server setup

### Connect your site

Start on a test site with HTTPS and a working sign-in. Get the kit and key in **Start here**. Pick the code that matches your backend and the integration you chose.

> **Two addresses to keep straight**  
> Your site is where people play. `CHIRP_PARTY_ORIGIN` is the Chirp address your server calls. Leave it unset for `https://chirp0.com` unless Manage shows another address. Use just the HTTPS origin, with no path or trailing slash.

#### Install or update the kit from a terminal

If you prefer, extract the ZIP into a private folder named `Chirp-Party-Kit` beside your server code. Confirm the adapter files sit directly inside it. The commands below do the same job with a backup and file checks. Use Python 3.9 or later and Node.js 22 or later. Run one block from your project folder. Change the ZIP name if your copy includes a version.

**Chromebook Linux**

```bash
kit="/mnt/chromeos/MyFiles/Downloads/Chirp-Party-Kit.zip"
target="$PWD/Chirp-Party-Kit"
python3 "$kit" check --target "$target" &&
python3 "$kit" install --target "$target" &&
python3 "$kit" verify --target "$target"
```

**Windows PowerShell**

```powershell
$kit = Join-Path $HOME 'Downloads\Chirp-Party-Kit.zip'
$target = Join-Path $PWD.Path 'Chirp-Party-Kit'
foreach ($step in 'check','install','verify') {
    py -3 "$kit" $step --target "$target"
    if ($LASTEXITCODE -ne 0) { throw "Stopped at $step" }
}
```

If a check detects local edits, keep that folder and install into a new one. Compare the two before merging. The installer only changes your local kit files.

### Cloudflare Workers

#### 1. Put the files in the right place

Use your existing Worker project. If you only have static hosting, add a Worker with access to your sign-in system first. Put the full kit beside the Worker entry file. Copy just these three browser files into the folder your Worker serves.

**Example project layout**

```text
src/index.mjs
src/Chirp-Party-Kit/game-worker.mjs
src/Chirp-Party-Kit/worker.mjs
src/Chirp-Party-Kit/…other kit files
public/party-games/party-games.html
public/party-games/party-games.css
public/party-games/widget.js
wrangler.toml
```

In your Wrangler config, merge these settings into the existing assets block. Use your real public folder. This example serves exact file names and lets the Worker check the session before serving assets.

**Wrangler TOML for a dedicated game Worker**

```toml
[assets]
directory = "./public"
binding = "ASSETS"
run_worker_first = true
html_handling = "none"
```

If your site already uses clean URLs, keep those rules. Make sure the asset lookup for `/party-games/party-games.html` returns the HTML file and does not redirect to a different page. Keep your existing app handler for requests outside the kit.

#### 2. Set the Worker secret

In Cloudflare, open **Workers & Pages**, pick the Worker and the right environment, then open **Settings → Variables and Secrets**. Add a **Secret** named `CHIRP_PARTY_KEY`, enter your key and save it. Check the Worker name before you deploy. Test and production can have different secrets.

#### 3. Connect your signed-in player

Put this at the top of your existing `fetch(request, env)` handler, before your site router. Replace `getVerifiedSession` with your real login check. It must check the current session on this host and return a stable account ID and a session CSRF token of at least 16 characters. A CSRF token lets the server check that a change came from this signed-in page.

##### Your server or Custom API on Workers

**Full game relay inside fetch**

```js
const { handlesParty, gameServer } = await import('./Chirp-Party-Kit/game-worker.mjs')
if (handlesParty(new URL(request.url).pathname)) {
  const session = await getVerifiedSession(request, env)
  if (session?.id == null || !String(session.id).trim() ||
      typeof session.csrf !== 'string' || session.csrf.length < 16) {
    return new Response('Sign in first.', { status: 401 })
  }
  return gameServer(request, env, {
    playerId: String(session.id),
    csrf: session.csrf
  })
}
```

##### Chirp servers on Workers

**Directory and hosted launches inside fetch**

```js
const { parties } = await import('./Chirp-Party-Kit/worker.mjs')
const path = new URL(request.url).pathname
if (path === '/party-games' || path.startsWith('/party-games/')) {
  const session = await getVerifiedSession(request, env)
  if (session?.id == null || !String(session.id).trim() ||
      typeof session.csrf !== 'string' || session.csrf.length < 16) {
    return new Response('Sign in first.', { status: 401 })
  }
  return parties(request, env, {
    playerId: String(session.id),
    csrf: session.csrf
  })
}
```

Pass the original request to the adapter. Read the session from the signed cookie or your session store. Leave the request body untouched for the adapter. Keep the rest of your handler below this block.

#### 4. Route the host the player opens

If your app Worker already serves the whole site, add the handler there. For an existing site behind Cloudflare, check that its DNS record is proxied. Open **Settings → Domains & Routes → Add → Route** and use a pattern such as `play.example.com/*` on the correct zone. Check for more specific routes that send game paths elsewhere.

If the Worker is the site itself, use a **Custom Domain** for that hostname. If it sits in front of an existing origin, pass other requests to your existing router or origin. Keep unrelated API requests and normal pages working.

> **A common setup mistake**  
> If the page opens on `play.example.com`, a game at `api.example.com` has a different origin. Give the browser relative game paths on `play.example.com`. Your Worker can still call your other API behind the scenes.

#### 5. Deploy the Worker and assets together

Use your normal deploy process. With Wrangler, run these from the project folder. The first checks the build locally. The second publishes it to the selected Worker. Use your test environment first.

**Check the Worker**

```bash
npx wrangler deploy --dry-run
```

**Deploy when ready**

```bash
npx wrangler deploy
```

Sign in on the test domain and open `/party-games`. Check that the game list loads. If the site opens its normal homepage instead, check the Worker route and the order of your fallback handler.

#### Which paths should the full Worker receive?

Use `handlesParty(pathname)` so the kit stays in charge of this list. If you split traffic across Workers, include the page itself as well as the paths below. The same rule applies to Node routing.

**Paths to check in your router**

```text
/party-games
/party-games/*
/api/game-parties/*
/api/party/runtime/*
/game-assets/*
/game-party-ui/*
/work/play/chirpetleague
/chirpetleague/web/*
/api/chirpetleague/profile
/api/solo/granny28/*
```

The game connections, events, practice frame and live frame all use those paths. Forward WebSocket upgrades and stream the event feed. Do not apply a shared cache to private replies.

### Node.js and Express

#### 1. Check your project

Use Node.js 22 or later. Put the full `Chirp-Party-Kit` folder beside the server file that loads it. Add the packages below if your project does not already use them. Set `CHIRP_PARTY_KEY` in the host’s secret settings before starting the process.

**Project terminal**

```bash
npm install express ws
```

#### 2. Connect your existing login

Use the same account lookup as the rest of your app. Mount the kit after your session middleware and JSON parser, before catch-all routes. In this example your middleware sets `req.user` and `req.session.csrf` only after checking the session. Map these names to your app.

**Shared callbacks in your server file**

```js
function access(req, res, next) {
  if (req.user?.id == null || !String(req.user.id).trim()) {
    return res.sendStatus(401)
  }
  next()
}

function write(req, res, next) {
  const token = req.session?.csrf
  if (!req.is('application/json') || typeof token !== 'string' ||
      token.length < 16 || req.get('x-csrf-token') !== token) {
    return res.sendStatus(403)
  }
  next()
}

const player = req => String(req.user.id)
const csrf = req => req.session.csrf
```

Keep your existing sign-in rules for suspended or expired accounts. Generate the CSRF token in your session layer. Your browser gets it from the directory after sign-in.

#### 3. Mount one adapter

##### Your server or Custom API on Node.js

Use the HTTP or HTTPS server that already serves the app. `readVerifiedSession` stands for your own lookup of the signed cookie on a raw upgrade request. It must check the account again each time it runs. Express middleware does not run on raw socket upgrades.

**Full relay for a server dedicated to game sockets**

```js
const games = require('./Chirp-Party-Kit/game-host.cjs').create()
games.mount(app, { access, write, player, csrf })

async function sessionPlayer(req) {
  const session = await readVerifiedSession(req)
  if (session?.id == null) throw Error('Sign in first.')
  return String(session.id)
}

server.on('upgrade', (req, socket, head) => {
  if (games.upgrade(req, socket, head, sessionPlayer)) return
  socket.destroy()
})
```

Already using sockets for other parts of your site? Put the `games.upgrade` check inside the existing upgrade handler. When it returns false, continue to that handler’s next route. Keep the final `socket.destroy()` only for upgrades that no route owns.

##### Chirp servers on Node.js

**Directory and hosted launches**

```js
const games = require('./Chirp-Party-Kit/party-kit.cjs').create()
games.mount(app, { access, write, player, csrf })
```

This option opens a hosted game in a frame. The kit handles the launch link. Your page must allow the frame from the Chirp origin shown in Manage.

#### 4. Check HTTPS and start your app

Serve HTTPS directly or use your trusted reverse proxy. Preserve the public Host and port and set `X-Forwarded-Proto` to `https` at that proxy. Only trust addresses you control. For the full relay, forward the WebSocket upgrade and stream events without buffering.

Start or reload your app with its normal command. Sign in and open `/party-games`. A game list means the browser, your app and Chirp can talk to each other. Test a match before you roll out to other domains.

### Add a second domain

Point each HTTPS hostname at the same deployment. Keep the key on the server and leave the Chirp origin alone. The adapters send the current page origin to Chirp as `x-party-site`. Use a host-only session cookie on each site. Keep the lobby, game frame and socket together on that exact origin, including the port.

Sign in on both sites with two test accounts. Open **Chirp Specials** and refresh the stats. A recent **Last API call** confirms that Chirp has heard from your backend. A working game and chat confirm the rest.

## Lobby

### Lobby appearance

Choose a name, chat layout and accent. Click **Preview** to try a local room with sample players. You can send a message or try a reaction. Nothing in the preview creates a live room.

### Add the lobby to your page

Paste this where you want the lobby. Load the script once. The code changes as you edit the preview. If you already use the kit’s `/party-games` page, it has a lobby built in.

**Lobby HTML**

```html
<chirp-parties layout="sidebar" accent="#becaff"
  brand-label="Chirp Parties"></chirp-parties>
<script src="/party-games/widget.js?v=244" defer></script>
```

#### How do I match the rest of my site?

Choose `sidebar`, `bottom` or `floating` for chat. Add `compact` to reduce spacing. Set `brand-label` to change the heading. It won’t change the site name shown to other players.

For more control, set these properties in your stylesheet or use this script after the element loads. Remove the accent attribute first so the theme can set the button color.

**Theme example**

```js
const lobby = document.querySelector('chirp-parties')
lobby.removeAttribute('accent')
lobby.style.setProperty('--cp-accent', '#c4d4ff')
lobby.style.setProperty('--cp-on-accent', '#121521')
lobby.style.setProperty('--cp-bg', '#111113')
lobby.style.setProperty('--cp-card', '#1b1b1e')
lobby.style.setProperty('--cp-radius', '18px')
lobby.style.setProperty('--cp-font', 'inherit')
```

#### Can I show just one part?

- **view="public"**  
  Start with the game list and public rooms.
- **view="match"**  
  Show the active room, game and chat. Players join through your own controls first.
- **view="chat"**  
  Show only chat. Use this if you already display the game in your own frame.

Keep a single game frame mounted for each player. Loading two copies can interrupt the first game.

### What players see while they wait

With **Your server**, click **Start** on a game to create a private room. Where a solo game or warmup exists, it opens right away. Copy the invite code or choose **List publicly**. Chat stays available while you play.

For most games, the first guest starts the shared round. Practice scores stay in practice. In Chirpet League the host picks an arena and clicks **Start match**. When a game already supports one player in the live room, it uses that room right away.

Click **Fullscreen** to keep the game and controls together. Open chat at the top left or use **Party** to invite someone, start a match or change games. Exit fullscreen with the corner button or Escape.

> **If a game has no solo mode**  
> You still have the room, invite code and chat. The kit waits for a playable round. It never adds a fake player to your party.

## Custom UI

### A fullscreen game with chat

For a custom screen, set up **Your server** first. You can keep the built-in lobby for finding games and use your own screen once someone has joined. The example includes a chat icon, unread count, fullscreen control and a way back to the party.

[Download the fullscreen example](https://chirp0.com/Chirp-Party-Overlay-Example.zip)

#### 1. Add the screen to your site

Copy just the `party-screen` folder from the example to your public files. Make sure `/party-screen/index.html` opens that page. If your site uses clean URLs, link to `/party-screen/` instead. Keep the existing widget files in `/party-games/`.

#### 2. Open it after joining

Use the same tab. The page reads the signed-in player’s room from `/party-games/directory`. You don’t need to put a room code or a token in the link. Set the back arrow to your own lobby if it lives elsewhere.

**Link from your lobby**

```html
<a href="/party-screen/index.html">Open game</a>
```

#### 3. Put the controls where you want them

Keep the frame and chat inside the same wrapper. Call `requestFullscreen()` on that wrapper from a button click. If you expand just the frame, everything outside it disappears. The game itself may keep its own shape and leave space at the edges.

For a different design, edit the HTML and CSS in the example. Keep `view="chat"` mounted and toggle its parent panel. This keeps messages flowing and avoids a second game connection.

### Use your own room controls

The full adapter gives your browser a same-site API. Start with a directory request. It returns games, public rooms, the current session’s CSRF token and `mine`. Before you join, `mine` is null. Keep that reply in memory and out of logs.

**Browser helper for the full adapter**

```js
async function getParty() {
  const reply = await fetch('/party-games/directory', {
    credentials: 'same-origin', cache: 'no-store', redirect: 'error'
  })
  if (!reply.ok) throw Error('Sign in on this site and try again.')
  return reply.json()
}

async function changeParty(state, action, fields = {}) {
  const room = state.mine
  const body = room ? { code: room.code, round: room.round, ...fields } : fields
  const reply = await fetch('/party-games/room/' + action, {
    method: 'POST', credentials: 'same-origin', redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': state.csrf
    },
    body: JSON.stringify(body)
  })
  const result = await reply.json()
  if (!reply.ok) throw Error(result.error || 'Refresh your party.')
  state.mine = result.mine
  await document.querySelector('chirp-parties')?.refresh()
  return state.mine
}
```

#### Connect a button to a room action

Call the helper from your own click handlers. Use the game or listing the player actually selected. Wait for each reply before sending the next action.

**Create a room from a selected game**

```js
async function createParty(game) {
  const state = await getParty()
  if (state.mine) return state.mine
  return changeParty(state, 'create', { game: game.id })
}
```

- **invite**  
  Join using `{ code: inviteCode }`. Ask the player for the eight character code.
- **join**  
  For a joinable shared listing with `kind === "hosted"`, pass `{ id: row.id, game: row.game }`. Let the lobby handle outside visits.
- **visibility**  
  The host sends `{ visibility: "public" }` or `{ visibility: "private" }`.
- **map and start**  
  For Chirpet League, send `map` with `{ map: arenaId }`. Send `start` after at least two players join.
- **switch**  
  The host sends `{ game: game.id }`. Check that the new game has enough seats.
- **message**  
  Send `{ text, nonce: crypto.randomUUID() }` with 1 to 500 trimmed characters. Reuse the nonce when retrying that same message.
- **typing and react**  
  When social features are available, send `{ active: true }` or `{ active: false }` for typing. Send `{ id: message.id, emoji: "👍" }` for a reaction.
- **leave**  
  Leave your seat. Confirm first if you’re the host because this can close the party for everyone.

#### Switch from practice to the live match

Use the URLs returned by the adapter. A practice frame has no live socket. A practice room can have players in chat before the match starts. Keep the same iframe while the URL stays the same.

**Select a frame from a fresh room reply**

```js
function gamePath(mine) {
  if (mine?.started) return mine.path
  if (mine?.practice) return mine.practicePath
  return null
}
```

Use the example’s URL checks and frame settings. Clear the frame on leave. If the URL changes, replace the old frame once. Assign the URL to the iframe directly. Fetching the game as text or opening it in a tab fails the frame check.

If you use the chat widget, listen for party changes and read the directory again. With a fully custom UI, open `/api/game-parties/<code>/events` with EventSource. Refresh on a new `room` version or a `closed` event. Close the stream when leaving. Fall back to a directory check every four seconds if the stream is down.

#### Build your own chat

Display `mine.messages` in order. Each message has an ID, name, site, text, time and a flag named `me`. Use `textContent` for player names and messages. Keep the most recent message ID so a refresh doesn’t add duplicates. Skip unread alerts for old history or messages you sent.

Only show the send button for a joined player. Send the message action through your own server. Keep the draft on a failed send. On success, update from the returned room and clear the draft.

#### Call the directory from a custom backend

Use this only on your server. The kit already does it for you. Start from an HTTPS origin your router serves and a trusted Chirp address from your config. Keep browser cookies separate from calls to Chirp.

**Server only, using verified configuration**

```js
async function catalog(env, site) {
  const origin = env.CHIRP_PARTY_ORIGIN || 'https://chirp0.com'
  const reply = await fetch(origin + '/api/party-partners/v1/directory', {
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + env.CHIRP_PARTY_KEY,
      'x-party-site': site
    }
  })
  if (!reply.ok) throw Error('Directory unavailable')
  return reply.json()
}
```

A hosted launch uses `POST /api/party-partners/v1/launch` with the same headers, JSON content type and either a game ID in `game` or a public listing ID in `id`. The returned link opens a panel. For games on your own origin, use the full adapter and room actions above. It also handles player identity, assets and live sockets.

### Listen for changes

- **chirp:party-change**  
  Check joined first. When it is true, read the game, title, round, players, host, practice and started fields.
- **chirp:round-start**  
  A live round opened or a player joined one already in progress. A solo warmup does not fire this event.
- **chirp:message**  
  New messages after the first history load include id, name, site, me and at. Text stays inside the party.

Put this element next to your widget and run the listener after the elements exist.

**Room label**

```html
<p id="room-status" aria-live="polite"></p>
```

**Update the label**

```js
const party = document.querySelector('chirp-parties')
const label = document.querySelector('#room-status')
party.addEventListener('chirp:party-change', ({ detail }) => {
  label.textContent = !detail.joined ? 'Choose a party'
    : detail.title + (detail.practice ? ' · Practice' : ' · ' + detail.players + ' playing')
})
```

## Testing

### Play through a test match

Use two signed-in accounts on your test site. For a second domain, sign into that host separately. The full relay checks below cover Your server and Custom API. For Chirp servers, check that a hosted game opens in its panel and both players can join.
- [ ] Open /party-games. The game list appears and normal site pages still load.
- [ ] Start a private game. A second account cannot see it in the public list.
- [ ] Choose a game with solo play. Move around in practice before anyone joins.
- [ ] Use the invite code on the second account. Check both names and the player count.
- [ ] Start the shared round. Practice goes away and only one game is running per player.
- [ ] Send a chat message in fullscreen. Close chat and confirm the game keeps running.
- [ ] List a party publicly. Join from the second site and check the site labels.
- [ ] Refresh one player’s tab. Reconnect and check that both players can still move.
- [ ] Change games, then end the party. Its public listing disappears and the frames close.

This list resets when you reload. The downloads always start with a clean checklist.

### Check the browser requests

Open Developer Tools → Network before you start. Filter by the paths below. Look at the status and type. Live URLs can include room codes and private tokens, so keep them out of screenshots.

- **/party-games/directory**  
  Expect a 200 JSON reply after signing in. For the full relay, check that server is true. After joining you should see a room in mine.
- **/wait and /court**  
  Expect an HTML frame on your page’s host. Practice uses wait. The shared round uses court. A script request should return JavaScript.
- **/events and sockets**  
  The events stream can stay pending while it sends updates. Check for a successful WebSocket upgrade during a live game. Practice does not need a live match socket.

#### Update or roll back

Update the Chirp service first, then install the new partner kit. Deploy the server, CSS and widget together. Change any script version in your page to `v=244`. Keep the last working release so you can restore it as a unit.

If you used the kit installer, keep its backup and run the command for your terminal from the same project folder with the variables from Server setup. Redeploy the restored version. For a manual install, restore your previous project files and hosting revision.

**Chromebook rollback**

```bash
python3 "$kit" rollback --target "$target"
```

**PowerShell rollback**

```powershell
py -3 "$kit" rollback --target "$target"
```

## Help

### Find a problem

Start with the first failed game request. A later warning can hide the reason a game didn’t open.

#### I can’t find the developer kit

Only the page owner can request access and create a key. Check that an admin has approved the HTTPS profile and game access. Open Chirp directly to manage access.

#### The lobby opens but the game list is empty

Check the key and API origin on the deployment serving this site. A 503 can mean missing settings. A 200 response containing your homepage means the site router handled a game request. Move the kit before that fallback.

#### Sign-in failed, 401 or 403

Sign in on the exact hostname you opened. Verify that the session cookie is valid there and the session has a CSRF token. A different app’s soundboard or analytics request tells you nothing about game access.

#### postMessage says the target origin does not match

Compare the page and frame addresses. For Your server, the protocol, hostname and port must all match. Check for a redirect to an API subdomain. Pass the original request into the Worker and use the kit’s relative frame URL. Keep the exact origin check.

#### FRAME_REQUIRED or a blank frame

Open the game inside the lobby. A background fetch or a new tab cannot replace an iframe. Preserve Sec-Fetch-Dest and the original request. Check that the catch-all router did not return your homepage.

#### Practice never starts

Confirm both ends use 2.4.4. Check mine.practice and mine.practicePath after creating a private room. If practice is true, the wait route needs to reach the same adapter as court. Some games start live immediately. Others have no solo build.

#### A script gets text/html or a MIME type error

Check the failed path. If you see /game-cloud/bootstrap/ in a partner game, update the Chirp service and reopen the match. That script belongs to Chirp account saves. For widget or runtime paths, check redirects and routing before changing headers. Never mark an HTML error page as JavaScript.

#### The game loads but players cannot move

Check WebSocket upgrades on the page host and the player ID returned for each connection. A socket must use the same signed-in player as the game page. Check that /events streams without caching or buffering.

#### Basket Bros starts but the match will not connect

Keep /party-games/play/ and /api/game-parties/ on the same server or Worker. Basket Bros opens a socket next to its game frame. Check that your site forwards WebSocket upgrades on both paths. Update the full kit and reopen the game.

#### Chirpet League loads practice but cannot start

Have the host pick a map and start after another player joins. Use the current kit’s returned path. Check that /api/game-parties/, /work/play/chirpetleague and /chirpetleague/web/ all go to the game handler.

#### The game reloads on every message

Mount one game frame. Keep it while the returned path stays the same. Your custom chat should use view="chat". Remove any second full lobby from the same screen.

#### Cloudflare analytics or Permissions Policy warnings

A blocked analytics beacon is separate from the game script. Check the actual game requests first. Leave the game security policy in place. If needed, exclude those game pages from optional analytics injection.

#### The second domain fails

Check DNS, HTTPS, Worker routes and sign-in on that domain. Keep the server key and the Chirp API address unchanged. A new page hostname does not require a new partner key.

#### A key was shared by mistake

Have the owner replace the key in Chirp Specials and update each deployment. Remove the old value from shared files and logs. If a user sign-in token was shared, ask the account provider to end that session too.

### Ask for help without sharing secrets

Include your kit version, hosting choice, browser, game name, what you clicked and the first failed path with its status. Replace room codes and file tickets with placeholders. Leave out the query string, cookies, keys, account IDs and message history.

**Example report**

```text
Party Kit 2.4.4 on Cloudflare Workers
Your server, two test domains
Practice loads. The second player joins, then the frame goes blank.
GET /api/game-parties/<code>/court returned 403
The request type was iframe.
```

#### Hosting and browser references

[Cloudflare routes](https://developers.cloudflare.com/workers/configuration/routing/routes/) · [Custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) · [Worker assets](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/) · [HTML paths](https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/) · [Secrets](https://developers.cloudflare.com/workers/configuration/secrets/) · [Express proxy settings](https://expressjs.com/en/guide/behind-proxies/) · [Fullscreen](https://developer.mozilla.org/en-US/docs/Web/API/Element/requestFullscreen) · [Window messages](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage)
