// Compaxy - server only.
//
// Three proxy engines share this one origin, and the routing table in sites.json
// decides which one serves which site:
//
//     base        fetch, rewrite and re-emit here          /proxy/<scheme>/<host>/<path>
//     scramjet    Scramjet v2 in a service worker          /scram/...
//     ultraviolet Ultraviolet in a service worker          /uv/service/...
//
// Ask it for a site and it redirects to the engine that owns it:
//
//     http://127.0.0.1:5201/?url=https://example.com/
//
// That address is the whole interface, so the proxy drops straight into an
// iframe on any page:
//
//     <iframe src="http://127.0.0.1:5201/?url=https://example.com/"></iframe>
//
// The base engine hands the browser a path-form address that mirrors the target
// (/proxy/<scheme>/<host>/<path>). That is what keeps a rewrite-only proxy
// correct: the browser's own URL keeps the upstream site's real path, so
// relative references, forms and client-side routers resolve exactly as they do
// on the original site, and no rewrite has to guess what a URL meant. The other
// engines have their own URL formats and are entered through /go/<engine>, which
// installs the engine before navigating.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  normalizeTargetUrl,
  toProxyUrl,
  fromProxyRequest,
  PROXY_PREFIX
} from "./src/urls.js";
import { handleProxy } from "./src/proxy.js";
import { handleUpgrade } from "./src/websocket.js";
import { stats as cacheStats } from "./src/cache.js";
import {
  blockedMessageForUrl,
  blockedHostPatterns,
  blockedHostRules,
  renderBlockedPage
} from "./src/blocklist.js";
import {
  ENGINES,
  ENGINE_IDS,
  engineForUrl,
  defaultEngine,
  routingSummary,
  tableProblem
} from "./src/engines.js";
import { directoryMount } from "./src/static-files.js";
import {
  NEEDS_ISOLATION,
  embedCapableEngine,
  isFramedRequest
} from "./src/embed.js";
import {
  scramjetPage,
  ultravioletPage,
  SCRAMJET_SW,
  UV_CONFIG,
  UV_SW
} from "./src/pages.js";
import { server as wisp } from "@mercuryworkshop/wisp-js/server";

// PORT is only honoured when it is an actual port: environments that set PORT
// to an empty string or 0 ("pick anything") must still land on the default,
// because nothing could discover the random one.
const requestedPort = Number(process.env.PORT);
const usingEnvPort =
  Number.isInteger(requestedPort) && requestedPort > 0;
const port = usingEnvPort ? requestedPort : 5201;

// Platforms such as Render inject PORT and probe 0.0.0.0 for a listening
// socket, so once a usable port comes from the environment we must bind every
// interface; a loopback-only bind is invisible to that probe and the deploy
// never finalizes. A plain local run (no usable PORT) stays on loopback.
const host =
  process.env.HOST || (usingEnvPort ? "0.0.0.0" : "127.0.0.1");
const accessLog = process.env.COMPAXY_LOG === "1";
const developmentCors = process.env.COMPAXY_DEV_CORS === "1";
if (
  developmentCors &&
  !["127.0.0.1", "::1", "localhost"].includes(host.toLowerCase())
) {
  throw new Error("COMPAXY_DEV_CORS=1 requires HOST to be a loopback address.");
}

// Wisp settings are global to the server module. These caps bound how many
// streams one browser can fan out through the transport; the default IP guards
// (private and loopback addresses refused) are deliberately left alone.
wisp.options.stream_limit_per_host = 64;
wisp.options.stream_limit_total = 512;
wisp.options.send_buffer_size = 32;

// The domain blocklist is enforced here too, and this is the important one for
// the service-worker engines: Scramjet and Ultraviolet open raw connections
// through Wisp, so refusing the destination host is what stops a blocked site
// loading through them. The engines' workers also refuse with the configured
// message; this is the backstop that does not depend on decoding their URLs.
const blockedHosts = blockedHostPatterns();
if (blockedHosts.length) {
  wisp.options.hostname_blacklist = blockedHosts;
}

function logAccess(req, res, target) {
  if (!accessLog) return;
  res.on("finish", () => console.log(`${req.method} ${res.statusCode} ${target}`));
}

function sendText(res, status, body, type = "text/plain; charset=utf-8") {
  res.writeHead(status, {
    "content-type": type,
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store"
  });
  res.end(body);
}

function sendJson(res, status, value) {
  sendText(res, status, JSON.stringify(value), "application/json; charset=utf-8");
}

// The brand artwork sits next to this file and is served by name index only, so
// no part of the request path ever reaches the filesystem. Each file is read
// once and held: the background alone is ~414 KB.
const PROJECT_ROOT = path.dirname(fileURLToPath(import.meta.url));
const ASSET_FILES = new Map([
  ["/background.png", "background.png"],
  ["/logo.png", "logo.png"],
  ["/favicon.png", "favicon.png"]
]);
const assetBodies = new Map();

// ---- engines ---------------------------------------------------------------
//
// Three engines are mounted side by side. Only the base engine lives in this
// repository; the other two are vendored from node_modules and served by
// name, so no request path ever reaches those directories directly.

const MODULES = path.join(PROJECT_ROOT, "node_modules");
const scramjetDist = path.join(MODULES, "@mercuryworkshop", "scramjet", "dist");
const controllerDist = path.join(MODULES, "@mercuryworkshop", "scramjet-controller", "dist");
const uvDist = path.join(MODULES, "@titaniumnetwork-dev", "ultraviolet", "dist");
const baremuxDist = path.join(MODULES, "@mercuryworkshop", "bare-mux", "dist");
const epoxyScramjetDist = path.join(MODULES, "@mercuryworkshop", "epoxy-transport", "dist");
const epoxyUltravioletDist = path.join(MODULES, "epoxy-uv", "dist");

// Long-lived engine code may be cached; a worker or config that changes must be
// revalidated, because a stale service worker is worse than a slow one.
const ENGINE_CACHE = "public, max-age=3600";
const VOLATILE_CACHE = "no-cache";

const sjFiles = directoryMount(scramjetDist, {
  cacheControl: ENGINE_CACHE,
  only: new Set(["scramjet.js", "scramjet.wasm"])
});
const controllerFiles = directoryMount(controllerDist, {
  cacheControl: ENGINE_CACHE,
  only: new Set(["controller.api.js", "controller.inject.js", "controller.sw.js"])
});
const uvFiles = directoryMount(uvDist, {
  cacheControl: ENGINE_CACHE,
  only: new Set(["uv.bundle.js", "uv.client.js", "uv.handler.js", "uv.sw.js"])
});
const baremuxFiles = directoryMount(baremuxDist, {
  cacheControl: ENGINE_CACHE,
  only: new Set(["index.js", "index.mjs", "worker.js"])
});
const epoxyScramjetFiles = directoryMount(epoxyScramjetDist, {
  cacheControl: ENGINE_CACHE,
  only: new Set(["index.js", "index.mjs"])
});
const epoxyUltravioletFiles = directoryMount(epoxyUltravioletDist, {
  cacheControl: ENGINE_CACHE,
  only: new Set(["index.js", "index.mjs"])
});
// Service-worker engines need SharedArrayBuffer for their Wisp transport, so
// their own surfaces are cross-origin isolated. `credentialless` (rather than
// require-corp) keeps third-party subresources and frames working, which matters
// because this proxy is meant to be embeddable.
function isolate(res) {
  res.setHeader("cross-origin-opener-policy", "same-origin");
  res.setHeader("cross-origin-embedder-policy", "credentialless");
  res.setHeader("cross-origin-resource-policy", "cross-origin");
}

function assetBody(file) {
  if (!assetBodies.has(file)) {
    try {
      assetBodies.set(file, fs.readFileSync(path.join(PROJECT_ROOT, file)));
    } catch (error) {
      console.error(`Brand asset ${file} is missing: ${error.message}`);
      return null;
    }
  }
  return assetBodies.get(file);
}

// A blocked domain gets its configured message, not a generic error, so the
// operator can explain why the site is unavailable.
function sendBlocked(res, message) {
  sendText(res, 403, renderBlockedPage(message), "text/html; charset=utf-8");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

// The default screen: the brand splash, then the one field this proxy exists
// for. Everything is sized in vh so the stack shrinks with the window and the
// cards always clear the wordmark baked into background.png.
// The entry screen: one page in the holder style. It is the brand line, one
// line about the proxy and a box of health rows fed by /health.
function entryPage() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Plutonium Network Compaxy API</title>
<meta name="theme-color" content="#050505">
<link rel="icon" type="image/png" href="/favicon.png">
<style>
  :root {
    color-scheme: dark;

    /* The same five colours as the Plutonium client. */
    --plu-base: #050505;
    --plu-height-1: #111111;
    --plu-height-2: #1d1d1d;
    --plu-muted: #4e4e4e;
    --plu-highlight: #fafafa;

    --edge: 1px solid var(--plu-height-2);
    --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }

  *,
  *::before,
  *::after {
    box-sizing: border-box;
  }

  body {
    min-height: 100vh;
    margin: 0;
    display: flex;
    flex-direction: column;
    background: var(--plu-base);
    color: var(--plu-highlight);
    font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    font-size: 15px;
    line-height: 1.6;
    -webkit-font-smoothing: antialiased;
  }

  .wrap {
    width: 100%;
    max-width: 820px;
    margin: 0 auto;
    padding: 0 24px;
  }

  /* Header */

  .top {
    border-bottom: var(--edge);
  }

  .top .wrap {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 64px;
  }

  .brand {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
  }

  .top a {
    color: var(--plu-muted);
    font-size: 13px;
    text-decoration: none;
  }

  .top a:hover {
    color: var(--plu-highlight);
  }

  /* Hero */

  .hero {
    padding: clamp(64px, 14vh, 128px) 0 clamp(56px, 10vh, 96px);
    text-align: center;
  }

  .title {
    margin: 0;
    font-size: clamp(40px, 8vw, 64px);
    font-weight: 600;
    line-height: 1;
    letter-spacing: -0.03em;
  }

  .lede {
    margin: 20px auto 0;
    max-width: 54ch;
    font-size: 15px;
    color: var(--plu-muted);
  }

  .lede strong {
    color: var(--plu-highlight);
    font-weight: 500;
    white-space: nowrap;
  }

  .action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 42px;
    margin: 32px 0 0;
    padding: 0 20px;
    border: var(--edge);
    border-radius: 999px;
    background: var(--plu-height-1);
    color: var(--plu-highlight);
    font-size: 13px;
    text-decoration: none;
    transition: border-color 0.16s ease;
  }

  .action:hover {
    border-color: var(--plu-muted);
  }

  .action:focus-visible,
  .top a:focus-visible {
    outline: 1px solid var(--plu-highlight);
    outline-offset: 3px;
  }

  /* Health */

  .health {
    padding: 0 0 72px;
  }

  .health-title {
    margin: 0 0 10px;
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--plu-muted);
  }

  .box {
    border: var(--edge);
    border-radius: 12px;
    background: var(--plu-height-1);
    overflow: hidden;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 14px 18px;
    border-top: var(--edge);
  }

  .row:first-child {
    border-top: 0;
  }

  .row-label {
    margin: 0;
    font-size: 13.5px;
    color: var(--plu-muted);
  }

  .row-value {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    font-family: var(--mono);
    font-size: 13.5px;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 999px;
    border: 1px solid var(--plu-highlight);
    background: transparent;
  }

  .row-value[data-state='ok'] .dot {
    background: var(--plu-highlight);
  }

  .row-value[data-state='down'] {
    color: var(--plu-muted);
  }

  .row-value[data-state='down'] .dot {
    border-color: var(--plu-muted);
    border-radius: 1px;
  }

  .row-value[data-state='loading'] {
    color: var(--plu-muted);
  }

  .foot {
    margin-top: auto;
    border-top: var(--edge);
  }

  .foot .wrap {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 6px 10px;
    padding-top: 20px;
    padding-bottom: 24px;
    font-size: 12.5px;
    color: var(--plu-muted);
    text-align: center;
  }

  .foot a {
    color: var(--plu-muted);
    text-decoration: none;
    border-bottom: 1px solid var(--plu-height-2);
  }

  .foot a:hover {
    color: var(--plu-highlight);
    border-color: var(--plu-muted);
  }

  .foot a:focus-visible {
    outline: 1px solid var(--plu-highlight);
    outline-offset: 2px;
  }

  .foot .sep {
    color: var(--plu-height-2);
    user-select: none;
  }

  @media (max-width: 520px) {
    .hero {
      padding: 56px 0 48px;
    }

    .row {
      padding: 13px 14px;
    }
  }
</style>
</head>
<body>
  <header class="top">
    <div class="wrap">
      <p class="brand">Compaxy</p>
      <a href="https://plutoniumnet.work/">plutoniumnet.work</a>
    </div>
  </header>

  <main class="wrap">
    <section class="hero">
      <h1 class="title">Compaxy</h1>
      <p class="lede">Web proxy for Plutonium. <strong>Three engines</strong>: fetch and rewrite, Scramjet v2 and Ultraviolet.</p>
      <a class="action" href="https://plutoniumnet.work/">Back to plutoniumnet.work</a>
    </section>

    <section class="health" aria-labelledby="health-title">
      <h2 class="health-title" id="health-title">Service health</h2>
      <div class="box">
        <div class="row">
          <p class="row-label">Status</p>
          <p class="row-value" id="stat-status" data-state="loading"><span class="dot" aria-hidden="true"></span><span id="stat-status-text">Checking</span></p>
        </div>
        <div class="row">
          <p class="row-label">Response time</p>
          <p class="row-value" id="stat-latency">-</p>
        </div>
        <div class="row">
          <p class="row-label">Uptime</p>
          <p class="row-value" id="stat-uptime">-</p>
        </div>
        <div class="row">
          <p class="row-label">Last check</p>
          <p class="row-value" id="stat-checked">-</p>
        </div>
      </div>
    </section>
  </main>

  <footer class="foot">
    <div class="wrap">
      <a href="https://github.com/Plutonium-Net/Plutonium/tree/Wisp">This project is 100% open source.</a>
      <span class="sep" aria-hidden="true">·</span>
      <a href="https://github.com/Plutonium-Net/Plutonium/blob/License/LICENSE">Plutonium License (PL) v1.0</a>
    </div>
  </footer>

  <script>
    (function () {
      var statusEl = document.getElementById('stat-status');
      var statusText = document.getElementById('stat-status-text');
      var latencyEl = document.getElementById('stat-latency');
      var uptimeEl = document.getElementById('stat-uptime');
      var checkedEl = document.getElementById('stat-checked');

      function pad(n) {
        return n < 10 ? '0' + n : '' + n;
      }

      function uptime(seconds) {
        if (typeof seconds !== 'number' || !isFinite(seconds)) return '-';
        var s = Math.max(0, Math.round(seconds));
        var days = Math.floor(s / 86400);
        s -= days * 86400;
        var hours = Math.floor(s / 3600);
        s -= hours * 3600;
        var mins = Math.floor(s / 60);
        s -= mins * 60;
        if (days) return days + 'd ' + hours + 'h';
        if (hours) return hours + 'h ' + mins + 'm';
        if (mins) return mins + 'm ' + s + 's';
        return s + 's';
      }

      function check() {
        var started = performance.now();
        fetch('/health', { cache: 'no-store', headers: { accept: 'application/json' } })
          .then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
          })
          .then(function (data) {
            var ms = Math.round(performance.now() - started);
            var ok = data.status === 'ok';

            statusEl.setAttribute('data-state', ok ? 'ok' : 'down');
            statusText.textContent = ok ? 'Operational' : 'Degraded';
            latencyEl.textContent = ms + ' ms';
            uptimeEl.textContent = uptime(data.uptime_s);

            var at = new Date(data.time);
            checkedEl.textContent = pad(at.getHours()) + ':' + pad(at.getMinutes()) + ':' + pad(at.getSeconds());
          })
          .catch(function () {
            statusEl.setAttribute('data-state', 'down');
            statusText.textContent = 'Unreachable';
          });
      }

      check();
      setInterval(check, 15000);
    })();
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  if (developmentCors) {
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader(
      "access-control-allow-methods",
      "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS"
    );
    res.setHeader(
      "access-control-allow-headers",
      req.headers["access-control-request-headers"] || "*"
    );
    res.setHeader("access-control-max-age", "600");
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "content-length": "0" });
      return res.end();
    }
  }

  const requestUrl = new URL(req.url, `http://${req.headers.host}`);

  try {
    // Brand artwork for the entry screen, addressed by name only.
    const assetFile = ASSET_FILES.get(requestUrl.pathname);
    if (assetFile) {
      const body = assetBody(assetFile);
      if (!body) return sendText(res, 500, "Brand asset unavailable.\n");
      res.writeHead(200, {
        "content-type": "image/png",
        "content-length": body.length,
        "cache-control": "public, max-age=86400"
      });
      return res.end(body);
    }

    // What the entry screen's health box asks for: the proxy answering this
    // very request, and how long the process has been up.
    if (requestUrl.pathname === "/health") {
      return sendJson(res, 200, {
        status: "ok",
        service: "compaxy",
        time: new Date().toISOString(),
        uptime_s: Math.round(process.uptime())
      });
    }

    // The older status card data: the proxy answering this very request, and
    // the response cache still inside its budget.
    if (requestUrl.pathname === "/healthz") {
      const cache = cacheStats();
      return sendJson(res, 200, {
        status: "ok",
        uptime: Math.round(process.uptime()),
        components: [
          { name: "proxy", ok: true },
          { name: "cache", ok: cache.bytes <= cache.budget }
        ],
        engines: ENGINE_IDS,
        defaultEngine: defaultEngine().id,
        cache
      });
    }

    // The engine service workers fetch this to refuse a blocked site with the
    // configured message rather than a transport error.
    if (requestUrl.pathname === "/blocked-hosts.json") {
      return sendJson(res, 200, blockedHostRules());
    }

    // ---- engine surfaces ---------------------------------------------------

    const sendScript = (body) => {
      res.writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "content-length": Buffer.byteLength(body),
        "cache-control": VOLATILE_CACHE
      });
      res.end(body);
    };

    // Worker and config scripts are generated here so their prefixes always
    // match the routes this server actually serves.
    if (requestUrl.pathname === "/scram/sw.js") {
      isolate(res);
      return sendScript(SCRAMJET_SW);
    }
    if (requestUrl.pathname === "/uv/sw.js") {
      isolate(res);
      return sendScript(UV_SW);
    }
    if (requestUrl.pathname === "/uv/uv.config.js") {
      isolate(res);
      return sendScript(UV_CONFIG);
    }

    if (requestUrl.pathname === "/scram/") {
      isolate(res);
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store"
      });
      return res.end(scramjetPage());
    }

    // A request arriving under an engine's prefix means that engine's worker was
    // not in control of it. Send the visitor back through the bootstrapper
    // instead of guessing what the engine's URL format means.
    if (requestUrl.pathname.startsWith(ENGINES.scramjet.route)) {
      const encoded = requestUrl.pathname.slice(ENGINES.scramjet.route.length);
      res.writeHead(302, {
        location: `/go/scramjet#${encoded}`,
        "cache-control": "no-store"
      });
      return res.end();
    }

    // Same contract for Ultraviolet: its encoded path cannot be decoded here
    // (the codec lives in its client bundle), so say what happened instead of
    // answering a bare 404.
    if (requestUrl.pathname.startsWith(ENGINES.ultraviolet.route)) {
      return sendText(
        res,
        404,
        "Ultraviolet is not controlling this request. Open the site again from /.\n"
      );
    }

    const bootstrappers = new Map([
      ["/go/scramjet", { engine: ENGINES.scramjet, page: scramjetPage }],
      ["/go/ultraviolet", { engine: ENGINES.ultraviolet, page: ultravioletPage }]
    ]);
    const bootstrapper = bootstrappers.get(requestUrl.pathname);
    if (bootstrapper) {
      // The entry point already refuses a blocked site, but a bootstrapper is
      // reachable directly, so it checks too.
      const requested = requestUrl.searchParams.get("url");
      const message = requested ? blockedMessageForUrl(requested) : null;
      if (message) return sendBlocked(res, message);

      // A frame cannot be cross-origin isolated, so this engine could never start
      // in one (see src/embed.js). Send the frame to the engine that can serve
      // the site there, rather than a screen it can never get past.
      if (
        requested &&
        isFramedRequest(req.headers) &&
        NEEDS_ISOLATION.has(bootstrapper.engine.id)
      ) {
        let embedTarget = null;
        try {
          embedTarget = normalizeTargetUrl(requested);
        } catch {
          embedTarget = null;
        }
        if (embedTarget) {
          res.writeHead(302, {
            location: toProxyUrl(embedTarget),
            "cache-control": "no-store"
          });
          return res.end();
        }
      }

      isolate(res);
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store"
      });
      return res.end(bootstrapper.page());
    }

    // Vendored engine code, addressed by prefix and served by name only.
    const engineMounts = [
      ["/sj/", [sjFiles, controllerFiles]],
      ["/uv/", [uvFiles]],
      ["/baremux/", [baremuxFiles]],
      ["/epoxy/", [epoxyUltravioletFiles]],
      ["/epoxy3/", [epoxyScramjetFiles]]
    ];
    for (const [prefix, mounts] of engineMounts) {
      if (!requestUrl.pathname.startsWith(prefix)) continue;
      isolate(res);
      const rest = requestUrl.pathname.slice(prefix.length);
      for (const mount of mounts) {
        if (mount(req, res, rest)) return;
      }
      return sendText(res, 404, "No such engine file.\n");
    }

    if (requestUrl.pathname.startsWith("/wisp/")) {
      return sendText(res, 426, "Wisp is a WebSocket endpoint; upgrade to connect.\n");
    }

    // Entry point: /?url=<address>. Resolve it, then serve the site from its
    // own mirrored path so the browser's URL stays meaningful.
    if (requestUrl.pathname === "/") {
      if (!requestUrl.search) {
        return sendText(
          res,
          200,
          entryPage(),
          "text/html; charset=utf-8"
        );
      }
      const raw = requestUrl.searchParams.get("url");
      if (raw === null) {
        return sendText(res, 400, "Missing ?url=<address>.\n");
      }
      let target;
      try {
        target = normalizeTargetUrl(raw);
      } catch (error) {
        return sendText(res, 400, `Cannot proxy that: ${error.message}\n`);
      }
      const blocked = blockedMessageForUrl(target);
      if (blocked) {
        return sendBlocked(res, blocked);
      }

      // The routing table decides, once, which engine serves this site. There is
      // no fallback: a site that does not work on its engine is a table edit. The
      // one thing that overrides it is where the request came from - a frame can
      // never be cross-origin isolated, so a worker engine would never boot there
      // and the server-side engine serves the site instead (see src/embed.js).
      const { engine } = engineForUrl(target);
      const served = embedCapableEngine(engine, isFramedRequest(req.headers));
      let location;
      if (served.id === "base") {
        location = toProxyUrl(target);
      } else if (served.id === "ultraviolet") {
        location = `/go/ultraviolet?url=${encodeURIComponent(target)}`;
      } else {
        // The target travels in the query so the bootstrapper's own request can
        // be checked against the blocklist before the engine starts.
        location = `/go/scramjet?url=${encodeURIComponent(target)}`;
      }
      res.writeHead(302, { location, "cache-control": "no-store" });
      return res.end();
    }

    if (requestUrl.pathname.startsWith(PROXY_PREFIX)) {
      let target;
      try {
        target = fromProxyRequest(requestUrl.pathname, requestUrl.search);
      } catch (error) {
        return sendText(res, 400, error.message);
      }
      logAccess(req, res, target);
      await handleProxy(req, res, target, { stripCorsHeaders: developmentCors });
      return;
    }

    sendText(res, 404, "Not found. Use /?url=<address> to proxy a site.\n");  } catch (error) {
    if (!res.headersSent) {
      sendText(res, 500, `Server error: ${error.message}\n`);
    } else {
      res.destroy();
    }
  }
});

server.on("upgrade", (req, socket, head) => {
  // An upgrade hijacks this socket out of Node's HTTP machinery, so nothing
  // else is listening for its errors. A client that drops mid-handshake must
  // end its own connection only - never the process that serves every tab.
  socket.on("error", () => socket.destroy());

  const requestUrl = new URL(req.url, `http://${req.headers.host}`);

  // Wisp: one endpoint per service-worker engine, both backed by the one Wisp
  // server. A Wisp connection is a raw byte stream to a host and port, so the
  // transport's own guards (no private or loopback addresses) stay on.
  if (requestUrl.pathname.startsWith("/wisp/")) {
    try {
      wisp.routeRequest(req, socket, head);
    } catch {
      socket.destroy();
    }
    return;
  }

  if (!requestUrl.pathname.startsWith(PROXY_PREFIX)) {
    socket.destroy();
    return;
  }
  let target;
  try {
    target = fromProxyRequest(requestUrl.pathname, requestUrl.search);
  } catch {
    socket.destroy();
    return;
  }
  logAccess(req, { on() {} }, target);
  handleUpgrade(req, socket, head, target).catch(() => socket.destroy());
});

server.on("error", (error) => {
  console.error(`Server failed to start: ${error.message}`);
  process.exit(1);
});

server.listen(port, host, () => {
  console.log(`Compaxy running at http://${host}:${port}`);
  console.log(`Embed it:  <iframe src="http://${host}:${port}/?url=https://example.com/"></iframe>`);
});
