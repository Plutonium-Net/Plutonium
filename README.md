# Plutonium Wisp

The Wisp gateway behind Plutonium's proxies. Wisp tunnels raw TCP and UDP streams from a browser over a single WebSocket, which is what Scramjet and Ultraviolet use for traffic a browser cannot fetch directly.

This branch is the `wisp-js` server with Plutonium's landing page, brand assets and Render configuration. The protocol implementation is upstream Mercury Workshop code.

## Run it

```bash
npm install
npm start
```

`npm start` runs the server CLI on `0.0.0.0` and `$PORT`, which is the shape Render expects. For local use:

```bash
npm run server_cli                      # 127.0.0.1:5001
npm run server_cli -- -H 0.0.0.0 -P 8080
```

| Command | Action |
| --- | --- |
| `npm start` | Server on `0.0.0.0:$PORT` |
| `npm run server_cli` | Server CLI with defaults |
| `npm run dev` | Rebuild the Webpack bundles on change |
| `npm run build` | Build the Webpack bundles (client, server and full) |
| `npm run build:prod` | Production bundle |

## Command line options

```
-H, --host <host>        listen address, default 127.0.0.1
-P, --port <port>        listen port, default 5001 or $PORT
-L, --logging <level>    DEBUG, INFO, WARN, ERROR or NONE, default INFO
-S, --static <dir>       serve static files from a directory
-C, --config <path>      JSON config file, same shape as wisp.options
-O, --options <json>     inline JSON config
```

Options set through `-C` or `-O` are merged into `wisp.options` before the server starts, so stream limits, versions and filters can be changed without editing code.

## Endpoints

| Route | Purpose |
| --- | --- |
| `GET /` | Landing page with a live status card |
| `GET /healthz` | JSON health, one row per subsystem |
| `GET /background.png`, `/logo.png`, `/favicon.png` | Brand assets |
| WebSocket upgrade on any path | Wisp connection |

The landing page fills its status card from `/healthz`, so it never claims the service is up before it has asked. With `-S`, every request is served from that directory. The landing page, `/healthz`, `/license` and the brand asset routes are not mounted.

```json
{
  "status": "ok",
  "version": "1.1.3",
  "region": null,
  "components": [
    { "name": "http", "ok": true, "detail": "wisp-js v1.1.3" },
    { "name": "wisp", "ok": true, "detail": "protocol v2" },
    { "name": "assets", "ok": true, "detail": "brand artwork" }
  ]
}
```

## Using it from a client

```js
import { client as wisp } from "@mercuryworkshop/wisp-js/client";

const conn = new wisp.ClientConnection("wss://your-wisp-host/");
const stream = await conn.create_stream("example.com", 80);
```

The server speaks Wisp v1 and v2 and negotiates what the client asks for. It handles the handshake, flow control, stream creation and the TCP and UDP relays that upstream implements.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `5001` | Port used when `-P` is not passed |
| `LOCATION` | unset | Region label shown on the landing page |

Server behaviour comes from Wisp options, not environment variables. Pass them with `-O` or a config file:

```bash
npm run server_cli -- -O '{"wisp_version": 2, "stream_limit_total": 64}'
```

Unknown option names are ignored by the server. Check `/healthz` after a change; it reports the configured protocol version.

## Deployment

`render.yaml` describes a free Render web service:

```yaml
buildCommand: npm install
startCommand: node ./src/bin/server_cli.mjs -H 0.0.0.0 -P $PORT
```

Free instances sleep after 15 minutes idle. Proxies reconnect, but the first connection after a quiet spell waits for the instance to wake. If that matters, keep it warm with a periodic request to `/healthz` or move to a paid instance.

Any host that can run Node and hold a WebSocket open works. Put it behind TLS: browsers refuse to open `ws://` from an HTTPS page, and the proxies that use this gateway run on HTTPS.

## Troubleshooting

**The landing page loads but the status card is red.** `/healthz` names the failing subsystem. A missing `assets` row means the brand PNGs are not beside `package.json`; a failed `wisp` row means the server is not listening.

**Connections drop during large transfers.** Check the stream limit in your options. The default is sized for proxy traffic, but a busy deployment can exceed it.

**A proxy connects and every stream fails.** Check the Wisp URL the proxy is configured with. It must point at this server, and the page must be on HTTPS so the browser allows `wss://`.

**Nothing appears in the logs.** The log level defaults to INFO. Start with `-L DEBUG` to see per-stream detail.

## Licence

This is a deployment copy of `wisp-js` by Mercury Workshop. The `LICENSE` file in this branch is the Plutonium Network WISP License, which permits testing and non-production use only; `package.json` still declares the upstream AGPL-3.0 field. Keep both the licence file and upstream attribution if you redistribute it. The landing page and brand assets belong to Plutonium Network.
