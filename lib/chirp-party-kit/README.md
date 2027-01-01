# Chirp Party Kit 2.4.3

Use one server key for any HTTPS domain or subdomain routed to your deployment. A player on `https://play.example.com` can join a player on `https://eu.brand.example` or a new tenant hostname. No per-domain approval or key rotation is needed. Each site keeps its own sign-in, CSRF token and game frame.

On Chirp, open **Partners → My pages → Manage → Chirp Specials → Your server**. Download the full kit or open the [interactive guide](/partners/party-games) for the embed generator, preview and test checklist. Only the partner owner can issue a key.

## Connect your domains

1. Install Network 2.4.3 on Chirp first. Keep the existing `CHIRP_PARTY_KEY` in the server’s secrets. Use the same key for each instance of that partner’s backend.
2. Point every domain at your server or Worker and configure TLS for each hostname. Route the lobby, scripts, API, game assets and WebSocket upgrades through that deployment. Preserve the public host and port when terminating TLS.
3. Keep `CHIRP_PARTY_ORIGIN` set to the fixed Chirp API origin shown in Manage. It defaults to `https://chirp0.com`. Never derive that address from a request. Adding a domain does not change it.
4. Use your app’s verified session on each host. Prefer a host-only cookie such as `__Host-session` with `Secure`, `HttpOnly`, `Path=/` and no `Domain` attribute. Use a CSRF token tied to that session. Validate the active site when resolving the session. Sign in separately on each domain.
5. Open `/party-games` on two hosts. Create a room on one and join with its invite code on the other. An account opening a different origin starts a separate player session.

The kit derives the site on each request. It sends `Authorization: Bearer <CHIRP_PARTY_KEY>` and `x-party-site` to the configured Chirp service. Custom backend integrations should send the same headers on directory, launch, play, resource and socket calls. Supply only the HTTPS origin, including any non-default port. Keep the server key, cookies and private player IDs out of browser code and logs. The partner’s profile URL still identifies the organization. Sign in with Chirp callback rules are unchanged.

## Install or update

The versioned ZIP contains the full kit. Use Python 3.9+ and Node.js 22+ to run it directly. You can also extract it into a new private folder without Python. Keep your deployment files and backup folders outside the public directory. If you downloaded the unversioned file from Manage, use its actual filename below.

Run these commands in the parent of your project’s `Chirp-Party-Kit` folder. For a new install the target can be absent. For an update the installer checks the supplied stock files, backs up the files it changes and stops on unrecognized local edits. Existing project files outside the manifest stay in place.

### Chromebook Linux

```bash
kit="/mnt/chromeos/MyFiles/Downloads/Chirp-Party-Kit-2.4.3.zip"
target="$PWD/Chirp-Party-Kit"
python3 "$kit" check --target "$target" &&
python3 "$kit" install --target "$target" &&
python3 "$kit" verify --target "$target"
```

Run only to roll back the local installation.

```bash
python3 "$kit" rollback --target "$target"
```

### Windows PowerShell

```powershell
$kit = Join-Path $HOME 'Downloads\Chirp-Party-Kit-2.4.3.zip'
$target = Join-Path $PWD.Path 'Chirp-Party-Kit'
foreach ($step in 'check','install','verify') {
    py -3 "$kit" $step --target "$target"
    if ($LASTEXITCODE -ne 0) { throw "Stopped at $step" }
}
```

Run only to roll back the local installation.

```powershell
py -3 "$kit" rollback --target "$target"
```

After installation or rollback, rebuild and deploy your server and matching assets together. The installer only changes local files. Keep the previous hosting revision available for rollback. A manual extraction can be undone by restoring your previous folder or hosting revision.

## Node.js 22 and Express

Use your existing Express and `ws` dependencies. Call `mount` once after the JSON parser and session middleware, before any fallback routes. Handle game upgrades in your existing upgrade dispatcher. Continue to your other handlers if `upgrade` returns false.

```js
const host = require('./Chirp-Party-Kit/game-host.cjs').create()
host.mount(app, { access, write, player, csrf })

server.on('upgrade', (req, socket, head) => {
  if (host.upgrade(req, socket, head, sessionPlayer)) return
  socket.destroy()
})
```

The example assumes a dedicated upgrade handler. Replace the last line with your other socket handler on a shared server.

| Callback | What your app supplies |
| --- | --- |
| `access(req, res, next)` | Require a valid signed-in session for this host. Reject suspended users. |
| `write(req, res, next)` | Require JSON and verify `X-CSRF-Token` against that session before allowing a write. |
| `player(req)` | Return a stable, nonempty account ID as a string. |
| `csrf(req, res)` | Return the CSRF token for that session. |
| `sessionPlayer(req)` | Verify the cookie on the raw upgrade request and return the same string ID. Recheck on later calls. |

The adapter sets `req.partySite` from the original `Host` on HTTP and upgrades before invoking your callbacks. Serve direct TLS or forward `X-Forwarded-Proto: https` from a loopback proxy or a proxy trusted by Express. Configure Express’s trusted proxy addresses before mounting. Have the proxy overwrite forwarded protocol headers and accept only hosts you serve. Keep the full kit together, including `party-origin.cjs` and `party-request.cjs`.

## Cloudflare Workers

Call the adapter inside your Worker’s fetch handler before the fallback router. Use your real `getVerifiedSession` implementation. Pass the original request so the adapter sees its URL, Origin and frame destination.

```js
const { handlesParty, gameServer } = await import('./Chirp-Party-Kit/game-worker.mjs')

if (handlesParty(new URL(request.url).pathname)) {
  const session = await getVerifiedSession(request, env)
  if (!session?.id) return new Response('Sign in first.', { status: 401 })
  return gameServer(request, env, {
    playerId: String(session.id),
    csrf: session.csrf
  })
}
```

Bundle the full kit with your Worker. Publish only `party-games.html`, `party-games.css` and `widget.js` in the `party-games` folder of your ASSETS binding. Configure the Worker to receive the game routes on every domain. Use a session CSRF token of at least 16 characters. Keep the key in Worker secrets.

## Embed and customize

Load the widget script once per page. For a custom page, use a single active game component and keep it mounted through room changes.

```html
<chirp-parties layout="sidebar" brand-label="Our parties" accent="#becaff" compact></chirp-parties>
<script src="/party-games/widget.js?v=243" defer></script>
```

Omit `view` for the complete lobby. The other views are `public` for discovery, `match` for the current match and chat, and `chat` for pages that already display a game. The layout choices are `sidebar`, `bottom` and `floating`. Small screens stack the controls. Remove `compact` for normal spacing. The brand only changes the interface. Site labels come from partner records.

```css
chirp-parties {
  --cp-accent: #becaff;
  --cp-bg: #101115;
  --cp-card: #1c1d24;
  --cp-radius: 20px;
  --cp-font: Inter, system-ui, sans-serif;
  --cp-on-accent: #151628;
}
```

The accent attribute wins over the theme variable. These defaults use dark surfaces. Set a contrasting on-accent color for dark buttons. Changing layout or brand updates the current widget in place.

### Events

All three events bubble through the component. Treat display labels as plain text. Keep them out of analytics logs.

| Event | When it fires | Selected fields on detail |
| --- | --- | --- |
| `chirp:party-change` | Join, leave, roster or room setting changed | joined, game, title, round, players, visibility, host, started |
| `chirp:round-start` | A playable round appears or the player joins an active game | game, round, heat, players |
| `chirp:message` | A new chat message arrives after the initial history | id, name, site, me, at |

A leave event contains only `joined: false`. The message event omits message text. The widget never includes private room codes or authentication credentials in these events. Use `refresh()` after your own room controls finish.

```js
const party = document.querySelector('chirp-parties')
const status = document.querySelector('#room-status')
party.addEventListener('chirp:party-change', ({detail}) => {
  if (status) status.textContent = detail.joined ? detail.title : 'Choose a party'
})
```

## Chat and match behavior

- In shared matches, people using Chirp and participating sites share one room. Chat belongs to signed-in seats. Only public room summaries appear in the directory.
- The widget displays the latest 50 messages and up to 20 activity events in memory. Switching games retains the conversation when the service keeps the same transcript. The service may clear it when players leave or the service restarts.
- Typing status expires after 4.5 seconds without a new signal. Each member can set one reaction per message. Re-select it to remove it. Sounds are off by default. Press the bell to enable alerts for incoming messages while the panel is closed or the page is unfocused.
- Existing independent Node games support room chat, typing and reactions. Their guest seats use local labels. The embedded Chirp panel retains its own interface.
- Games load once the service assigns a playable round. The widget keeps one frame through chat and roster updates, shows a loading state when changing games and offers a retry on failure. No speculative game requests or changes to protected game delivery are included.

## Verify on staging

Sign in on two domains with distinct accounts. Create a private room. Confirm it is hidden from the second site. Publish the room, join from that site and confirm both screens show the same players. Exchange messages, type and stop, react, hide the panel and send another message. Switch games and confirm that both players can move. Close the host's room and check the public listing disappears.

If one domain fails, check the TLS route, forwarded host, host-only sign-in cookie, CSRF token and WebSocket upgrade on that host. A court needs an iframe with the original fetch destination. If a game fails, record only the time, displayed error code, game name and response status. Keep full URLs, private room codes, cookies and keys out of reports. The interactive guide explains the most common errors.
