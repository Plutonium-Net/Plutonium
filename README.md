# CF-Wisp

A Wisp server that runs on Cloudflare Workers, written in Rust and compiled to WebAssembly. Wisp lets a browser open raw TCP streams through a WebSocket, which is what the Scramjet and Ultraviolet proxies use for traffic they cannot fetch themselves.

Visit the Worker over HTTPS and it answers with a short plain-text health report. Wisp clients connect to the WebSocket on the same host:

```
wss://<worker-host>/
```

## What clients get

```js
import { client as wisp } from "@mercuryworkshop/wisp-js/client";

const conn = new wisp.ClientConnection("wss://your-worker.example.com/");
const stream = await conn.create_stream("example.com", 80);
```

The endpoint speaks Wisp v1 and v2 and negotiates the version the client asks for. It streams bytes both ways and closes the stream when either side disconnects.

## Limits

This is sized for small API clients, not for browsing.

- **TCP only.** UDP is not available because Workers' `connect()` is TCP. A client asking for a UDP stream is closed with `ServerStreamInvalidInfo`.
- **Six streams per connection**, and **one stream per `host:port`**. A seventh request, or a second request to the same host and port, is closed with `ServerStreamThrottled`.
- Counters in the health report belong to the isolate that answers the request. Cloudflare runs many isolates and evicts them, so the numbers reset on a cold start and do not describe the whole deployment.

## Health page

A normal HTTPS request returns something like:

```
CF-WispJS running

endpoint:    wss://cf-wisp.example.workers.dev/
protocol:    Wisp v1/v2 over WebSocket
uptime:      4m 12s (since this isolate's first request)
sessions:    3 active, 41 total
tcp streams: 5 active, 88 total
host filter: enabled (^([a-z0-9-]+\.)*example\.com$)
limits:      TCP only, 6 streams per connection, 1 per host:port
scope:       this isolate only (counters reset on cold start)
```

The host filter line reports whether `allowed_host_regex` is set, and prints the pattern. It is useful for a quick check that the Worker is live and that your variables took effect.

## Host filtering

Set a Worker variable named `allowed_host_regex` to a Rust regular expression. Hostnames that do not match are closed with `ServerStreamBlockedAddress`. The close is not logged, and the current `src/lib.rs` still dials after closing the stream, so this filters what the client sees rather than blocking the network path.

```
name = "cf-wisp"
main = "build/worker/shim.mjs"
compatibility_date = "2023-12-01"

[vars]
allowed_host_regex = "^([a-z0-9-]+\\.)*example\\.com$"
```

An invalid pattern is logged and ignored, so a typo does not take the endpoint down. Without the variable, any hostname the network allows can be reached, which is why it should be set on anything public.

## Build and run locally

You need Node.js 20 or newer, npm, and a Rust toolchain with the `wasm32-unknown-unknown` target. The build script installs Rust and `worker-build` on first use if they are missing, which is how Cloudflare's build image works, but a local install is faster.

```bash
npm install
npm run dev      # wrangler dev --env dev
npm run deploy   # wrangler deploy
```

The build runs `scripts/cf-build.sh`, which calls `worker-build`. The release build is optimised for size (`opt-level = "s"`, LTO, stripped) and passes the wasm-opt feature flags that current `rustc` output needs. `worker-build` is pinned to `0.1.3` in the script; keep it in step with the `worker` crate in `Cargo.lock`.

To compile without Wrangler:

```bash
bash scripts/cf-build.sh          # release
bash scripts/cf-build.sh --dev    # development profile
```

The output is `build/worker/shim.mjs`, which is the entry point named in `wrangler.toml`.

## Deploying

```bash
npx wrangler deploy
```

If you connect the repository to Cloudflare Workers Builds instead, use `bash scripts/cf-build.sh` as the build command and `npx wrangler deploy` as the deploy command. The build image has Node but no Rust, which is why the script installs the toolchain itself.

## Troubleshooting

**The deploy fails while compiling Rust.** Check that the `wasm32-unknown-unknown` target installed, and that `worker-build` matches the `worker` crate version in the lockfile. Delete `build/` and `target/` and retry.

**A stream closes immediately.** Six streams per connection and one per host and port are enforced. Reuse an existing stream or open a second connection.

**A client cannot reach a host you expected.** If `allowed_host_regex` is set, the pattern must match the hostname as sent by the client. Check the health page for the filter line, and read the Worker logs for the blocked host.

**Counters look wrong after a while.** They are per isolate and reset on eviction. The Wisp endpoint still works; only the numbers are local.

## Licence

The Wisp protocol and the mux implementation come from Mercury Workshop (`wisp-mux`, `wisp-js`, `epoxy-tls`). Keep their notices when you redistribute this Worker.
