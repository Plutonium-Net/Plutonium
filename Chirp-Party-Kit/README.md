# Chirp Specials · Multiplayer games

One approved partner and one server key cover every game in Chirp's live multiplayer catalog. Both integration options share the same private codes, public directory, player limits and matches. An existing 2.1.1 key still works. Replace the entire developer kit when you upgrade.

## Choose an integration

| Your goal | Node 22 | Cloudflare Workers | Player sign-in |
| --- | --- | --- | --- |
| Serve games on your own domain | `game-host.cjs` | `game-worker.mjs` | Your site's account |
| Show a Chirp game panel within your page | `party-kit.cjs` | `worker.mjs` | Your site and the Chirp panel |
| Design your own catalog and public list | Mount either adapter, then use its JSON endpoints | Same | Follows the selected adapter |

With **Your server**, your backend serves the game page, game resources, party controls, live updates and game socket at your HTTPS origin. The game client runs in the player's browser. Chirp supplies the installed build and coordinates the matching seats and game events. Games that use a player as the simulation host still do so. You need an active connection to Chirp during play. There is no game-by-game setup or install.

## Get connected

1. Open **Partners → My pages → Manage → Chirp Specials → Multiplayer games**. Verify the approved HTTPS domain and expand **Included games**. Ask a Chirp admin to update the domain if needed.
2. As the owner, select **Create server key**. Store the one-time value as `CHIRP_PARTY_KEY` in your backend secrets. Set `CHIRP_PARTY_ORIGIN` to the exact origin displayed on your page, with no trailing slash.
3. Download the developer kit. Keep it outside the public web root. Deploy one adapter per site and keep the JS, CSS, and server modules on the same version.
4. Open `/party-games` while signed in. Start a private game. The owner can see the last API connection by selecting **Refresh** in Manage.

Keep the key out of browser code, URLs, logs and repositories. Replacing a key closes the previous server's connected seats. Ownership and website changes invalidate keys. Ask an administrator to review access if game access was explicitly revoked.

## Node 22 · Your server

Install `ws` in the Express project that already handles your site's sessions. Use the same HTTP server that serves your app. Register the routes after normal session handling and before the catch-all. The example assumes your site provides the functions described below.

```bash
npm install ws
```

```js
const games = require('./Chirp-Party-Kit/game-host.cjs').create()
app.use('/party-games', express.json({ limit: '16kb' }))
app.use('/api/game-parties', express.json({ limit: '1200kb' }))
games.mount(app, {
  access: requireSignedInUser,
  write: verifyCsrfAndOrigin,
  player: req => String(req.user.id),
  csrf: req => req.csrfToken()
})

server.on('upgrade', (req, socket, head) => {
  if (games.upgrade(req, socket, head, sessionPlayer)) return
  handleOtherUpgrades(req, socket, head)
})

async function sessionPlayer(req) {
  const user = await readVerifiedSessionUser(req)
  return user?.id == null ? null : String(user.id)
}
```

- `requireSignedInUser` verifies the current session, rejects suspended users, and sets `req.user`. Return HTTP 401 on failure.
- `verifyCsrfAndOrigin` checks your origin and the session's `X-CSRF-Token` on writes. `req.csrfToken()` supplies the matching value. Apply your normal per-user and per-IP rate limits.
- `readVerifiedSessionUser` checks the original upgrade request using your site's session library. Verify that the session is still active each time this function runs. The HTTP player and socket callback must return the same stable string. Never accept a browser-supplied identity.
- `handleOtherUpgrades` represents your existing WebSocket routing. If you have no other sockets, destroy unmatched sockets. Integrate the game branch into a single upgrade dispatcher so other handlers leave claimed sockets alone.

Call `await games.close()` when draining the server. The adapter transfers game resources as streams. Configure the front end to preserve the registered Host and support WebSocket upgrades and streaming event responses.

## Cloudflare Workers · Your server

Bundle `game-worker.mjs` and `match-controls.cjs` with your Worker. Keep the key in a Worker secret and set the origin as a binding. Put `party-games.html`, `widget.js` and `party-games.css` in the `/party-games/` folder in the `ASSETS` binding. Route the game paths through the Worker before the static site fallback. Connect `getVerifiedSession` and `handleSite` to your own application.

```js
import { handlesParty, gameServer } from './Chirp-Party-Kit/game-worker.mjs'

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname
    if (!handlesParty(path)) return handleSite(request, env, ctx)
    const session = await getVerifiedSession(request, env)
    if (session?.id == null) return new Response('Sign in first.', {status: 401})
    return gameServer(request, env, {
      playerId: String(session.id),
      csrf: session.csrf
    })
  }
}
```

Return the same verified account ID for HTTP and WebSocket requests. Use an unpredictable per-session CSRF token of at least 16 characters. Test the deployed Worker with two users and a full game on a staging domain approved for the feature. The Worker handles the player connection and inherits the network's existing match state.

## Route and data boundaries

Run the server integration on your approved HTTPS host. A dedicated game origin is useful when your main site already owns these paths. Have the origin approved before creating a key. Isolate game pages from sensitive account surfaces.

| Site path | Purpose |
| --- | --- |
| `/party-games` and `/party-games/*` | Signed-in page, widget and controls |
| `/api/game-parties/<code>/*` | Court, event stream, track data and game-specific sockets |
| `/api/party/runtime/<ticket>` | One-time, player-bound dependencies |
| `/game-assets/*` and selected `/game-party-ui/*` styles | Active game's media and shared styles |
| `/work/play/chirpetleague`, `/chirpetleague/web/*`, `/api/chirpetleague/profile` | Unity match, player files and temporary match profile |
| `/api/solo/granny28/*` | Game resources required by the installed renderer |

Serve the kit over HTTPS. Allow your own origin in `frame-src` and your own HTTPS and WSS origins in `connect-src`. Preserve the game's response policies. Never cache a personalized directory, a court, an event stream or a runtime ticket on a shared cache. Keep your existing account routes private. Only the game hosts and paths defined in the adapter participate.

The adapter derives a site-specific player reference on your server. Players use temporary partner names in matches. Account credentials, profile saves, personal records, purchases and Chirp-only social features stay separate. Private invite codes are shared with room members. Public listings show the host site, game, capacity and occupancy. A player who knows a private code can join a room with free seats.

## Show games or just public parties

Use this in a signed-in page after mounting one adapter. Load the widget script once per document.

```html
<chirp-parties></chirp-parties>
<script src="/party-games/widget.js" defer></script>
```

Use `<chirp-parties view="public"></chirp-parties>` for a compact directory. Players can enter games from the list while the page stays open. With the full widget, use the game cards or enter an eight-character private code.

- New parties start private. Share the code directly, or choose **List publicly** to appear on Chirp and every participating site. Only the host can change this.
- **Make private** removes the public listing. It keeps seated players. Reopening the party generates a new public ID.
- Choose **Switch games** to move the whole group to another game with enough seats. It ends the current round. Chirpetleague hosts can choose an arena and start a match. Other games use their native start rules.
- Match events update the current party. Public directories can lag by a few seconds. The game server checks capacity and visibility again at admission.

## Build your own page

With Your server, GET `/party-games/directory` at your origin using the player's session. Use `games` for the current catalog, `rooms` for public parties, `stats` for totals, and `mine` for the player's active party. Display site and game names as text. Use `csrf` as the `X-CSRF-Token` header on JSON POST requests. Do not store it in page URLs.

| POST path under `/party-games/room/` | JSON fields |
| --- | --- |
| `create` | `game` from the catalog |
| `invite` | `code` from a private invitation |
| `join` | `id` and `game` from a joinable shared listing with `kind: "hosted"` |
| `visibility` | `code` and `visibility` set to `public` or `private` |
| `switch` | `code`, `round` and destination `game` |
| `map`, `start` | `code`, `round` and, for map selection, `map` |
| `leave` | `code` of the current party |

Use the returned `mine` object. Wait until `mine.started` and `mine.path` are present. Mount that same-origin court in the game iframe once per path. Keep the frame mounted when the roster changes. Subscribe to `/api/game-parties/<code>/events` and refresh on a new room version. The supplied widget shows the full implementation, including legacy partner-hosted listings with `kind: "local"`.

## Chirp servers · Embedded option

For a Chirp-hosted game panel on Node, use `require('./Chirp-Party-Kit/party-kit.cjs').create()` in the Express example. Mount only the `/party-games` routes and skip the game socket handler. For a hosted panel in Workers, import `parties` from `worker.mjs` and pass `request`, `env` and the same authenticated `{playerId, csrf}` when the path is `/party-games` or begins with `/party-games/`. Serve the same three static assets as above.

This option uses Chirp sign-in inside the panel. Allow the displayed Chirp origin in `frame-src`. Some browsers restrict embedded sessions. Use Your server for a site-account experience.

## Backend catalog API

The base is `/api/party-partners/v1` at the configured Chirp origin. Send `Authorization: Bearer <server-key>` from your backend only. Use GET `/directory` for cached public lists and GET `/games` for current IDs and capacities. To open a Chirp panel, POST `/launch` with `{"game":"<id>"}` or `{"id":"<listing>"}` and use the returned URL in your panel. Launch tickets expire after five minutes.

Existing custom games using `localPaths` can keep using the older `party-kit.cjs` snapshot and guest admission flow. Only those independent rooms need PUT `/rooms` and POST `/admit`. These legacy endpoints are separate from the shared game host. Do not publish a second copy of a shared room. Standalone ZIP distribution is optional and independent of live play.

## Before inviting players

1. Create on your site. Check that a second site's directory does not show the private room. Join by code.
2. Publish a different room. Confirm that Chirp and a second partner show it once. Join from both on a game with at least three seats.
3. Start the game, verify input from both sides and switch to another game. Confirm the room count and visibility stay correct.
4. Make the room private. Joining via the old public ID must fail. Leave as host and check that the room closes everywhere.
5. If the game loads without a second player, check both accounts, site origin, socket routing, session callback and the active game build. A 409 generally means the party changed. Refresh before retrying.
