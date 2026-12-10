# Plutonium Status

A static status page for Plutonium services. It reads the Stelena status API, shows each target as up, slow or down, and counts down to the next check.

There is no build step and no framework. Four files plus a logo, on the same
monochrome surfaces as the other Plutonium pages. `aurora.js` is no longer
loaded; the file stays in the branch but nothing uses it.

## Run it

```bash
npx serve .
# or
python3 -m http.server 8080
```

Open the address the server prints; the Python command uses port 8080. The page talks to the bot at `https://stelena.plutoniumnet.work` by default, so it shows live data as soon as it loads.

## Pointing it at another bot

The API base is resolved in this order:

1. A `?api=` query parameter, for example `?api=https://status.example.com`.
2. A value saved in `localStorage` under `stelena:api`.
3. `window.STELENA_API` from `config.js`.
4. The built-in default.

Edit `config.js` for a permanent change:

```js
window.STELENA_API = "https://stelena.example.com";
```

The bot URL is public, so it is safe to commit. Leave the value empty to keep the default.

## What the page shows

- A connection pill: Connecting or Reconnecting, Live, Polling, Offline.
- An overall level from the snapshot: operational, partially degraded, major outage or unknown, with the bot's note.
- A countdown to the next check, recomputed locally every 200 ms against the server clock, so it stays accurate between pushes.
- Counts of targets that are up, slow and down, the number of targets in the list (the UI labels it checks) and when the last check ran.
- Filter chips built from the target list's group names, and sections grouped the same way.
- A banner when an operator is running a simulated state, so nobody mistakes a rehearsal for an outage.
- A footer with the target list source, last update time and check interval.

## How it connects

1. Opens a WebSocket to `<api>/status/ws`.
2. Applies `snapshot` frames as they arrive, and `tick` frames once a second for the countdown.
3. If the socket fails more than five times in a row, it falls back to polling `GET <api>/status` every five seconds.
4. While polling, it retries the socket every 30 seconds and returns to it when it reconnects.

Frames carry `sentAt`, so the page can correct for clock drift between the visitor and the server.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page markup and the empty sections the client fills |
| `styles.css` | Dark theme, level colours, countdown bar, responsive layout |
| `app.js` | API resolution, socket, polling fallback, rendering, filters |
| `config.js` | Deploy-time API base |
| `logo.png` | Favicon and header mark |

## Deploying

Upload the five files (`index.html`, `styles.css`, `app.js`, `config.js`, `logo.png`) to any static host. HTTPS is required if the bot is served over HTTPS, because a browser will not open a `ws://` socket from an HTTPS page.

The bot answers cross-origin requests and reflects the request origin, so the page does not need a proxy. Keep that in mind if you host it somewhere unexpected; anyone can read the public status data.

## Troubleshooting

**The pill stays on Connecting.** Check that the bot URL is reachable and that `/status` answers in a browser. A wrong host or a sleeping bot instance both look like this.

**It shows Polling instead of Live.** The WebSocket is being blocked, often by a proxy or a host that strips upgrade headers. Polling keeps the page working; fixing the upgrade path restores live updates.

**The countdown shows a dash.** The snapshot has no `nextCheckAt` while a check pass is running. That is expected; the page shows a dash and an empty bar.
