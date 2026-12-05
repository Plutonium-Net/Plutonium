# Compaxy

A self-hosted web proxy with three engines behind one origin. Ask it for a site with a query parameter, and it picks the engine that site is assigned to in `sites.json`, then serves the site through that engine.

```
browser or iframe  ->  this process  ->  one of three engines  ->  upstream site
   ?url=...             routing table
```

| Engine | How it proxies | Needs |
| --- | --- | --- |
| `base` | Fetches, rewrites and returns pages server-side | Nothing |
| `scramjet` | Scramjet v2 in a service worker | Wisp transport, HTTPS or localhost |
| `ultraviolet` | Ultraviolet 3 in a service worker | Wisp transport, HTTPS or localhost |

Compaxy is the browsing engine used by Plutonium. It runs as a single Node process and needs no database.

## Requirements

- Node.js 20 or newer
- Network access to the sites you intend to open

## Run it

```bash
npm install
npm start                # http://127.0.0.1:5201
```

Useful variations:

```bash
PORT=8080 npm start              # another port
HOST=0.0.0.0 npm start           # bind elsewhere; read the security section first
COMPAXY_LOG=1 npm start          # log every proxied request
COMPAXY_DEV_CORS=1 npm start     # permissive CORS for local development
COMPAXY_SITES=./my-sites.json npm start
```

`COMPAXY_DEV_CORS=1` allows wildcard CORS and answers preflight requests. The server refuses to start with this flag unless `HOST` is `localhost`, `127.0.0.1` or `::1`. It does not allow credentialed cross-origin requests. Leave it off outside local development.

## Use it

Point an iframe at the `?url=` address. That is the entire interface:

```html
<iframe src="http://127.0.0.1:5201/?url=https://duckduckgo.com/?q=compaxy"></iframe>
```

`?url=` looks the host up in the routing table and redirects to the engine that owns it:

```
http://127.0.0.1:5201/?url=https://duckduckgo.com/   ->  /proxy/https/duckduckgo.com/
http://127.0.0.1:5201/?url=https://netflix.com/      ->  /proxy/https/netflix.com/
http://127.0.0.1:5201/?url=https://example.com/      ->  /go/scramjet?url=https%3A%2F%2Fexample.com%2F
```

The base engine keeps the target path on this origin as `/proxy/<scheme>/<host>/<path>`. The worker engines are entered through a bootstrapper at `/go/<engine>`, because a service worker has to install and activate before the navigation it is meant to intercept.

## Routing table

`sites.json` in the project root decides which engine serves which host.

```json
{
  "default": "scramjet",
  "sites": [
    { "hosts": ["duckduckgo.com", "wikipedia.org"], "engine": "base" },
    { "hosts": ["netflix.com"], "engine": "base" },
    { "hosts": ["*.games.example"], "engine": "ultraviolet" }
  ]
}
```

- A bare host matches the domain and every subdomain. `*.example.com` matches subdomains only.
- Entries are tried in order, so list specific hosts before broad ones.
- Unlisted sites use `default`.
- There is no fallback. A site is served by one engine, so a site that misbehaves on that engine is fixed by editing the table, not by retrying. Keeping a site on one engine also keeps its cookies and storage in one place.
- A missing or malformed table is reported at startup and every site uses the default, so a bad edit does not take the proxy down. The table is read once at startup; restart after editing it.

The entry page prints the current table with the engine each site maps to.

## Routes

| Route | Serves |
| --- | --- |
| `/proxy/<scheme>/<host>/<path>` | Base engine, mirroring the target path |
| `/scram/` | Scramjet v2 frame host; pages under `/scram/<frame>/<url>` |
| `/uv/service/` | Ultraviolet proxied pages |
| `/go/scramjet`, `/go/ultraviolet` | Bootstrappers |
| `/wisp/scram/`, `/wisp/uv/` | Wisp WebSocket endpoints, one per worker engine |
| `/healthz` | Health JSON |

Engine code is vendored from `node_modules` and served by fixed names: `/sj/` for the Scramjet bundle, wasm and controller, `/uv/` for Ultraviolet, `/baremux/` and `/epoxy/` for the Ultraviolet transport, `/epoxy3/` for the Scramjet transport. The service workers and configs at `/scram/sw.js`, `/uv/sw.js` and `/uv/uv.config.js` are generated so their prefixes match the routes this server serves.

## What each file owns

| File | Responsibility |
| --- | --- |
| `server.js` | Routing, brand assets, engine surfaces, `/proxy/...`, Wisp upgrades, the `?url=` entry point |
| `sites.json` | The site to engine table |
| `src/engines.js` | Table loader, engine registry, host matching |
| `src/pages.js` | Bootstrappers, Scramjet frame host, generated workers and configs |
| `src/static-files.js` | Traversal-safe mounts for vendored engine code |
| `src/urls.js` | `/proxy/...` scheme handling, `?url=` normalisation, SSRF checks |
| `src/blocklist.js` | Domain blocklist, per-domain messages, the `403` page |
| `src/headers.js` | Header and cookie translation |
| `src/rewrite.js` | HTML and CSS rewriting with charset decoding |
| `src/shim.js` | Runtime shim injected into every base-engine document |
| `src/proxy.js` | Upstream fetch: manual redirects, buffering for rewriteable types, streaming for the rest, range requests |
| `src/websocket.js` | Base-engine WebSocket relay |
| `src/cache.js` | LRU response cache, 4 MB per entry and 64 MB total |
| `tools/check-sites.js` | Conformance check against a running instance |

## Behaviour worth knowing

**Service workers need a trustworthy origin.** Scramjet and Ultraviolet register service workers, which browsers allow only on HTTPS or localhost. Over plain HTTP on a LAN address, both bootstrappers show an error instead of half-working.

**Cross-origin isolation is scoped and credentialless.** Both worker engines need `SharedArrayBuffer` for their Wisp transport, so their surfaces send `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless`. Ultraviolet adds the same pair to the pages it serves. `credentialless` keeps third-party subresources and framed pages loading, which a proxy that is itself embedded cannot give up.

**A frame is never isolated, so framed traffic uses the base engine.** A document framed by a host that is not isolated cannot be isolated itself, and a host page usually cannot be isolated without losing the ability to frame anything. Scramjet and Ultraviolet need that isolation, so a request arriving with `Sec-Fetch-Dest: iframe` is served by the server-side engine. The table still decides for top-level visits. The bootstrappers also fall back when `crossOriginIsolated` is false, which covers browsers that send no fetch metadata.

**Wisp is shared but has two endpoints.** `/wisp/scram/` and `/wisp/uv/` reach the same Wisp server, so each engine's connections are distinguishable in logs and proxy configuration. Private and loopback destinations are refused by the transport, and per-connection stream counts are capped.

## Checking a deployment

With the server running:

```bash
BASE=http://127.0.0.1:5201 node tools/check-sites.js
node tools/check-sites.js --json
```

The check loads each target through `?url=` and records which engine the redirect chose. For base-engine sites it follows the redirect to the mirrored address, confirms the document was rewritten and samples subresources. Sites routed to a worker engine are reported as needing a real browser. Results are written to `reports/`.

## Security

Do not expose Compaxy to the internet without authentication. There is no password gate. Put it behind an authenticating reverse proxy, or keep it on a private network.

Private and loopback ranges are refused, including through DNS resolution, but that is a guardrail and not access control. `HOST=0.0.0.0` makes the proxy reachable from your whole network.

## Licence

Compaxy bundles Scramjet, Ultraviolet, Wisp and Epoxy from Mercury Workshop and Titanium Network. Their licences apply to that code; keep the notices when you redistribute it.
