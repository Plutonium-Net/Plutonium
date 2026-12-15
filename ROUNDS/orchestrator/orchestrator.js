"use strict";

// ROUNDS orchestrator: it knows the regions, checks their health and keeps a
// short list of the rooms each region holds. It never touches game traffic.
//
//   node orchestrator/orchestrator.js      -> http://127.0.0.1:8125
//   PORT=3000 REGIONS="USW=usw.example.com,EU=eu.example.com" node ...
//
// No dependencies.

const http = require("http");
const https = require("https");
const crypto = require("crypto");

const PORT = Number(process.env.PORT) > 0 ? Number(process.env.PORT) : 8125;
const HOST = process.env.HOST || (process.env.RENDER ? "0.0.0.0" : "127.0.0.1");

// The key that a region must send with its report.
const REPORT_KEY = String(process.env.REPORT_KEY || "rounds-report-2026");

// How often to ask each region for its health, and how long a report holds.
const POLL_MS = 5000;
const ROOM_TTL_MS = 30000;

const DEFAULT_REGIONS = [
  { code: "USW", name: "United States West (Oregon)", host: "rounds-us-west.plutoniumnet.work" },
  { code: "USE1", name: "United States East 1 (Virginia)", host: "rounds-us-east-1.plutoniumnet.work" },
  { code: "USE2", name: "United States East 2 (Ohio)", host: "rounds-us-east-2.plutoniumnet.work" },
  { code: "EU", name: "Europe (Frankfurt)", host: "rounds-europe.plutoniumnet.work" },
  { code: "AS", name: "Asia (Singapore)", host: "rounds-asia.plutoniumnet.work" }
];

// REGIONS="USW=usw.example.com,EU=eu.example.com" replaces the list.
const REGIONS = (() => {
  const raw = String(process.env.REGIONS || "").trim();
  if (!raw) return DEFAULT_REGIONS;

  const known = new Map(DEFAULT_REGIONS.map(region => [region.code, region]));
  const list = raw.split(",").map(item => item.trim()).filter(Boolean).map(item => {
    const [code, host] = item.split("=").map(part => String(part || "").trim());
    const base = known.get(code.toUpperCase());
    return {
      code: code.toUpperCase(),
      name: base ? base.name : code.toUpperCase(),
      host
    };
  }).filter(region => region.code && region.host);

  return list.length ? list : DEFAULT_REGIONS;
})();

// ---- state ----

// code -> { ok, ms, at, misses }
const health = new Map(REGIONS.map(region => [region.code, { ok: false, ms: null, at: 0, misses: 0 }]));

// room name -> { region, at }
const rooms = new Map();

// short code, without the region prefix -> { region, at }
const aliases = new Map();

// ---- small helpers ----

function nowIso() {
  return new Date().toISOString();
}

function log(line) {
  console.log(`${nowIso().slice(11, 23)} ${line}`);
}

function getJson(region, path, timeoutMs) {
  return new Promise(resolve => {
    const started = Date.now();
    // A region host may carry its own scheme, for a local test.
    const base = /^https?:\/\//i.test(region.host) ? region.host.replace(/\/+$/, "") : "https://" + region.host;
    const lib = /^http:\/\//i.test(base) ? http : https;
    let settled = false;
    const done = value => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    let target;
    try {
      target = new URL(base + path);
    } catch {
      done({ status: 0, body: null, ms: 0 });
      return;
    }

    const req = lib.get(target, { timeout: timeoutMs, headers: { accept: "application/json" } }, res => {
      const parts = [];
      res.on("data", chunk => parts.push(chunk));
      res.on("end", () => {
        let body = null;
        try {
          body = JSON.parse(Buffer.concat(parts).toString("utf8"));
        } catch {
          body = null;
        }
        done({ status: res.statusCode, body, ms: Date.now() - started });
      });
    });

    req.on("timeout", () => {
      req.destroy();
      done({ status: 0, body: null, ms: Date.now() - started });
    });
    req.on("error", () => done({ status: 0, body: null, ms: Date.now() - started }));
  });
}

function healthyRegions() {
  return REGIONS.filter(region => {
    const state = health.get(region.code);
    return state && state.ok;
  });
}

// A room code can name its region: USW-AYRAQC. The prefix is enough to send
// the player to the right server, even before the region reports the room.
function regionFromCode(code) {
  const text = String(code || "").trim().toUpperCase();
  const dash = text.indexOf("-");
  if (dash <= 0) return null;
  const prefix = text.slice(0, dash);
  return REGIONS.find(region => region.code === prefix) || null;
}

// The player sends the round trips it measured itself. The lowest healthy
// value wins. Regions the player did not measure use our own measurement.
function pickRegion(measured) {
  const candidates = healthyRegions();
  if (!candidates.length) return null;

  let best = null;
  for (const region of candidates) {
    const own = measured.get(region.code);
    const state = health.get(region.code);
    const ms = Number.isFinite(own) ? own : state.ms == null ? 1000 : state.ms;
    if (!best || ms < best.ms) best = { region, ms };
  }
  return best.region;
}

function regionJson(region) {
  const state = health.get(region.code) || { ok: false, ms: null };
  const held = [...rooms.values()].filter(item => item.region === region.code).length;
  return {
    code: region.code,
    name: region.name,
    host: region.host,
    ok: Boolean(state.ok),
    ms: state.ms,
    rooms: held
  };
}

// ---- health polling ----

async function pollRegion(region) {
  const state = health.get(region.code);
  const answer = await getJson(region, "/health", 2500);
  const ok = answer.status === 200 && answer.body && answer.body.status === "ok";

  state.at = Date.now();
  if (ok) {
    const wasDown = !state.ok;
    state.ok = true;
    state.misses = 0;
    state.ms = answer.ms;
    if (wasDown) log(`region ${region.code} is up (${answer.ms} ms)`);
  } else {
    state.misses += 1;
    // One miss can be a slow moment. Two in a row is a dead region.
    if (state.misses >= 2 && state.ok) log(`region ${region.code} is down`);
    if (state.misses >= 2) state.ok = false;
  }
}

async function pollAll() {
  await Promise.all(REGIONS.map(region => pollRegion(region).catch(() => {})));
}

// ---- room directory ----

function dropOldRooms() {
  const limit = Date.now() - ROOM_TTL_MS;
  for (const [code, item] of rooms) {
    if (item.at < limit) rooms.delete(code);
  }
  for (const [code, item] of aliases) {
    if (item.at < limit) aliases.delete(code);
  }
}

function recordReport(regionCode, list) {
  const keep = new Set();
  const keepAliases = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const code = String(raw || "").trim().toUpperCase();
    if (!code) continue;
    keep.add(code);
    rooms.set(code, { region: regionCode, at: Date.now() });

    // A player may type the short code without the region prefix.
    const dash = code.indexOf("-");
    if (dash > 0) {
      const short = code.slice(dash + 1);
      keepAliases.add(short);
      aliases.set(short, { region: regionCode, at: Date.now() });
    }
  }

  // A room that the region did not list has closed.
  for (const [code, item] of rooms) {
    if (item.region === regionCode && !keep.has(code)) rooms.delete(code);
  }
  for (const [code, item] of aliases) {
    if (item.region === regionCode && !keepAliases.has(code)) aliases.delete(code);
  }
}

// ---- page ----

function page() {
  const rows = REGIONS.map(region => {
    const item = regionJson(region);
    return `<div class="row">
          <p class="row-label">${item.name} <span class="code">${item.code}</span></p>
          <p class="row-value" data-region="${item.code}" data-state="${item.ok ? "ok" : "down"}"><span class="dot" aria-hidden="true"></span><span class="state">${item.ok ? "ok" : "down"}</span><span class="ms">${item.ms == null ? "-" : item.ms + " ms"}</span><span class="rooms">${item.rooms} ${item.rooms === 1 ? "room" : "rooms"}</span></p>
        </div>`;
  }).join("\n        ");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>ROUNDS Orchestrator</title>
<meta name="description" content="Region routing and room lookup for ROUNDS. Game traffic never passes through this service.">
<meta name="theme-color" content="#050505">
<link rel="icon" href="data:,">
<style>
  :root {
    color-scheme: dark;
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
  *::after { box-sizing: border-box; }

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

  .wrap { width: 100%; max-width: 820px; margin: 0 auto; padding: 0 24px; }

  .top { border-bottom: var(--edge); }
  .top .wrap { display: flex; align-items: center; justify-content: space-between; min-height: 64px; }
  .brand { margin: 0; font-size: 15px; font-weight: 600; }
  .top a { color: var(--plu-muted); font-size: 13px; text-decoration: none; }
  .top a:hover { color: var(--plu-highlight); }

  .hero { padding: clamp(64px, 14vh, 128px) 0 clamp(56px, 10vh, 96px); text-align: center; }
  .title { margin: 0; font-size: clamp(40px, 8vw, 64px); font-weight: 600; line-height: 1; letter-spacing: -0.03em; }
  .lede { margin: 20px auto 0; max-width: 54ch; font-size: 15px; color: var(--plu-muted); }
  .lede strong { color: var(--plu-highlight); font-weight: 500; white-space: nowrap; }
  .action {
    display: inline-flex; align-items: center; justify-content: center;
    height: 42px; margin: 32px 0 0; padding: 0 20px;
    border: var(--edge); border-radius: 999px; background: var(--plu-height-1);
    color: var(--plu-highlight); font-size: 13px; text-decoration: none;
    transition: border-color 0.16s ease;
  }
  .action:hover { border-color: var(--plu-muted); }
  .action:focus-visible, .top a:focus-visible { outline: 1px solid var(--plu-highlight); outline-offset: 3px; }

  .health { padding: 0 0 72px; }
  .health-title { margin: 0 0 10px; font-size: 11px; font-weight: 500; letter-spacing: 0.14em; text-transform: uppercase; color: var(--plu-muted); }
  .box { border: var(--edge); border-radius: 12px; background: var(--plu-height-1); overflow: hidden; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 18px; border-top: var(--edge); }
  .row:first-child { border-top: 0; }
  .row-label { margin: 0; font-size: 13.5px; color: var(--plu-muted); }
  .code { font-family: var(--mono); font-size: 11px; letter-spacing: 0.08em; color: #555; }
  .rooms { color: var(--plu-muted); }
  .row-value { margin: 0; display: flex; align-items: center; gap: 8px; font-family: var(--mono); font-size: 13.5px; font-variant-numeric: tabular-nums; text-align: right; }
  .dot { flex: none; width: 7px; height: 7px; border-radius: 999px; border: 1px solid var(--plu-highlight); background: transparent; }
  .row-value[data-state='ok'] .dot { background: var(--plu-highlight); }
  .row-value[data-state='down'] { color: var(--plu-muted); }
  .row-value[data-state='down'] .dot { border-color: var(--plu-muted); border-radius: 1px; }
  .ms { color: var(--plu-muted); }

  .foot { margin-top: auto; border-top: var(--edge); }
  .foot .wrap { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 6px 10px; padding-top: 20px; padding-bottom: 24px; font-size: 12.5px; color: var(--plu-muted); text-align: center; }
  .foot a { color: var(--plu-muted); text-decoration: none; border-bottom: 1px solid var(--plu-height-2); }
  .foot a:hover { color: var(--plu-highlight); border-color: var(--plu-muted); }
  .foot .sep { color: var(--plu-height-2); user-select: none; }

  @media (max-width: 520px) {
    .hero { padding: 56px 0 48px; }
    .row { padding: 13px 14px; }
  }
</style>
</head>
<body>
  <header class="top">
    <div class="wrap">
      <p class="brand">ROUNDS Orchestrator</p>
      <a href="https://rounds.plutoniumnet.work/">rounds.plutoniumnet.work</a>
    </div>
  </header>

  <main class="wrap">
    <section class="hero">
      <h1 class="title">ROUNDS Orchestrator</h1>
      <p class="lede">It picks a region for a new room and says where an old room lives. The match itself runs between the two players and their region, and <strong>never</strong> through here.</p>
      <a class="action" href="https://rounds.plutoniumnet.work/">Play ROUNDS</a>
    </section>

    <section class="health" aria-labelledby="health-title">
      <h2 class="health-title" id="health-title">Regions</h2>
      <div class="box">
        ${rows}
      </div>
    </section>
  </main>

  <footer class="foot">
    <div class="wrap">
      <a href="https://rounds.plutoniumnet.work/">rounds.plutoniumnet.work</a>
      <span class="sep" aria-hidden="true">·</span>
      <a href="/regions">/regions</a>
    </div>
  </footer>

  <script>
    (function () {
      function pad(n) { return n < 10 ? '0' + n : '' + n; }

      function draw(list) {
        for (var i = 0; i < list.length; i++) {
          var item = list[i];
          var el = document.querySelector('.row-value[data-region="' + item.code + '"]');
          if (!el) continue;
          el.setAttribute('data-state', item.ok ? 'ok' : 'down');
          el.querySelector('.state').textContent = item.ok ? 'ok' : 'down';
          el.querySelector('.ms').textContent = item.ms == null ? '-' : item.ms + ' ms';
          el.querySelector('.rooms').textContent = item.rooms + (item.rooms === 1 ? ' room' : ' rooms');
        }
      }

      function refresh() {
        fetch('/status', { cache: 'no-store', headers: { accept: 'application/json' } })
          .then(function (res) { return res.json(); })
          .then(function (data) { if (data && data.regions) draw(data.regions); })
          .catch(function () {});
      }

      refresh();
      setInterval(refresh, 15000);
    })();
  </script>
</body>
</html>`;
}

// ---- http ----

function send(res, status, type, body) {
  res.writeHead(status, {
    "Content-Type": type,
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(body);
}

function sendJson(res, status, value) {
  send(res, status, "application/json", JSON.stringify(value));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on("data", chunk => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("too large"));
        req.destroy();
        return;
      }
      parts.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(parts).toString("utf8")));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const path = url.pathname;

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "content-type"
    });
    res.end();
    return;
  }

  if (req.method === "GET" && (path === "/" || path === "/index.html")) {
    return send(res, 200, "text/html; charset=utf-8", page());
  }

  if (req.method === "GET" && path === "/health") {
    dropOldRooms();
    return sendJson(res, 200, {
      status: healthyRegions().length ? "ok" : "degraded",
      service: "rounds-orchestrator",
      time: nowIso(),
      uptime_s: Math.round(process.uptime()),
      regions: REGIONS.length,
      healthy: healthyRegions().length,
      rooms: rooms.size
    });
  }

  if (req.method === "GET" && path === "/status") {
    dropOldRooms();
    return sendJson(res, 200, {
      status: "ok",
      time: nowIso(),
      uptime_s: Math.round(process.uptime()),
      regions: REGIONS.map(regionJson)
    });
  }

  if (req.method === "GET" && path === "/regions") {
    return sendJson(res, 200, {
      orchestrator: true,
      regions: REGIONS.map(region => {
        const item = regionJson(region);
        return { code: item.code, name: item.name, host: item.host, ok: item.ok, ms: item.ms };
      })
    });
  }

  // GET /route?rtt=USW:40,USE:62
  if (req.method === "GET" && path === "/route") {
    const measured = new Map();
    for (const part of String(url.searchParams.get("rtt") || "").split(",")) {
      const [code, ms] = part.split(":");
      if (!code || !ms) continue;
      const value = Number(ms);
      if (Number.isFinite(value)) measured.set(code.trim().toUpperCase(), value);
    }

    const region = pickRegion(measured);
    if (!region) return sendJson(res, 503, { error: "no healthy region" });

    const item = regionJson(region);
    return sendJson(res, 200, { code: item.code, host: item.host, ms: item.ms });
  }

  // GET /room/CODE
  if (req.method === "GET" && path.startsWith("/room/")) {
    dropOldRooms();
    const code = decodeURIComponent(path.slice("/room/".length)).trim().toUpperCase();

    // The prefix names the region, so the answer does not wait for a report.
    const byPrefix = regionFromCode(code);
    if (byPrefix) {
      return sendJson(res, 200, {
        room: code,
        code: byPrefix.code,
        host: byPrefix.host,
        age_ms: 0,
        source: "prefix"
      });
    }

    const held = rooms.get(code) || aliases.get(code);
    if (!held) return sendJson(res, 404, { error: "room not found", room: code });

    const region = REGIONS.find(entry => entry.code === held.region);
    if (!region) return sendJson(res, 404, { error: "region gone", room: code });

    return sendJson(res, 200, {
      room: code,
      code: region.code,
      host: region.host,
      age_ms: Date.now() - held.at
    });
  }

  // POST /report  { "key": "...", "region": "EU", "rooms": ["AKIEWQ"], "players": 2 }
  if (req.method === "POST" && path === "/report") {
    let body;
    try {
      body = JSON.parse(await readBody(req, 65536));
    } catch {
      return sendJson(res, 400, { error: "bad body" });
    }

    if (String(body.key || "") !== REPORT_KEY) return sendJson(res, 403, { error: "bad key" });

    const regionCode = String(body.region || "").trim().toUpperCase();
    const region = REGIONS.find(entry => entry.code === regionCode);
    if (!region) return sendJson(res, 404, { error: "unknown region" });

    recordReport(regionCode, body.rooms);
    return sendJson(res, 200, {
      ok: true,
      region: regionCode,
      rooms: [...rooms.values()].filter(item => item.region === regionCode).length
    });
  }

  send(res, 404, "text/plain; charset=utf-8", "not found");
});

server.listen(PORT, HOST, () => {
  console.log(`ROUNDS orchestrator: http://${HOST}:${PORT}/`);
  console.log(`Regions: ${REGIONS.map(region => region.code + "=" + region.host).join(", ")}`);
  pollAll().catch(() => {});
  setInterval(() => {
    pollAll().catch(() => {});
    dropOldRooms();
  }, POLL_MS);
});
