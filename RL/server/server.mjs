// Local/Render server for the Rocket League web port clone.
// Serves the page and static files from ../client and the game files from
// ./cache. A file that is not in ./cache is fetched from the split LFS sites
// (chunks 0-18425 from https://rl-1.plutoniumnet.work, chunks 18426-21127
// from https://rl-2.plutoniumnet.work; shared data-sclazy/, r2-gz-c22/ and
// index-v2.txt from rl-1). Set RL_LFS_BASE to one base URL for every file, or
// to "" to turn the remote off (missing files then answer 404). mirror.mjs
// fills ./cache when run by hand, so the game also runs from disk alone.
// On Render it listens on 0.0.0.0 and uses the PORT Render sets.
// Also runs the local multiplayer server at /mm (mm.mjs).
import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { handleMmHttp, createMmWebSocketServer } from "./mm.mjs";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.join(ROOT, "..", "client");
const CACHE = path.join(ROOT, "cache");
const LFS_BASE = process.env.RL_LFS_BASE === undefined ? null : process.env.RL_LFS_BASE.replace(/\/+$/, "");
const RL1 = "https://rl-1.plutoniumnet.work";
const RL2 = "https://rl-2.plutoniumnet.work";
const SPLIT_BOUNDARY = 18425;
// which upstream serves a game file path when RL_LFS_BASE is not set
function upstreamFor(urlPath) {
  const m = /^\/data\/(\d+)(?:\.\d+)?$/.exec(urlPath);
  if (m && Number(m[1]) > SPLIT_BOUNDARY) return RL2;
  return RL1;
}
const PORT = Number(process.env.PORT || process.env.RL_PORT) || 8787;
const HOST = process.env.PORT ? "0.0.0.0" : "127.0.0.1";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".mp4": "video/mp4",
  ".txt": "text/plain; charset=utf-8",
};

// game file paths live in ./cache
const isGameFile = p => /^\/(data(-[a-z0-9]+)?|r2-gz-c22)\//.test(p) && !p.includes("..");

const cachePath = urlPath => path.join(CACHE, urlPath.replace(/^\/+/, ""));
const missingLogged = new Set();

function sendFileRange(req, res, file, size, type) {
  const range = req.headers.range;
  const headers = {
    "Content-Type": type || "application/octet-stream",
    "Accept-Ranges": "bytes",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "Content-Range,Content-Length,Accept-Ranges,Content-Type",
  };
  let start = 0, end = size - 1, status = 200;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (m) {
      if (m[1] === "" && m[2] !== "") { start = Math.max(0, size - Number(m[2])); }
      else { start = Number(m[1]); if (m[2] !== "") end = Math.min(Number(m[2]), size - 1); }
      if (start > end || start >= size) {
        res.writeHead(416, { "Content-Range": `bytes */${size}`, ...headers });
        return res.end();
      }
      status = 206;
      headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    }
  }
  headers["Content-Length"] = end - start + 1;
  res.writeHead(status, headers);
  if (req.method === "HEAD") return res.end();
  const rs = fs.createReadStream(file, { start, end });
  rs.on("error", () => res.destroy());
  rs.pipe(res);
}

async function serveStatic(req, res, urlPath) {
  const rel = urlPath === "/" || urlPath === "/page.html" ? "index.html" : urlPath.slice(1);
  const file = path.normalize(path.join(SITE, rel));
  if (!file.startsWith(SITE)) { res.writeHead(403); return res.end(); }
  let st;
  try { st = await fsp.stat(file); } catch { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("not found"); }
  if (!st.isFile()) { res.writeHead(404); return res.end(); }
  sendFileRange(req, res, file, st.size, MIME[path.extname(file).toLowerCase()] || "application/octet-stream");
}

// Game files not in ./cache come from the LFS site, with the same range and
// CORS behaviour as a local file.
async function proxyGameFile(req, res, urlPath) {
  const base = LFS_BASE !== null ? LFS_BASE : upstreamFor(urlPath);
  const url = base + urlPath;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const headers = {};
      if (req.headers.range) headers.Range = req.headers.range;
      const r = await fetch(url, {
        method: req.method === "HEAD" ? "HEAD" : "GET",
        headers,
        signal: AbortSignal.timeout(120000),
      });
      if (r.status === 404) {
        if (!missingLogged.has(urlPath)) {
          missingLogged.add(urlPath);
          console.log(`[cache] MISSING ${urlPath} (not in ./cache and not at ${base})`);
        }
        res.writeHead(404, { "Content-Type": "text/plain", "Access-Control-Allow-Origin": "*" });
        return res.end("not in local cache");
      }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const out = {
        "Content-Type": r.headers.get("content-type") || "application/octet-stream",
        "Accept-Ranges": "bytes",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Expose-Headers": "Content-Range,Content-Length,Accept-Ranges,Content-Type",
      };
      const len = r.headers.get("content-length");
      if (len) out["Content-Length"] = len;
      const cr = r.headers.get("content-range");
      if (cr) out["Content-Range"] = cr;
      res.writeHead(r.status, out);
      if (req.method === "HEAD" || !r.body) return res.end();
      const body = Readable.fromWeb(r.body);
      body.on("error", () => res.destroy());
      body.pipe(res);
      return;
    } catch (e) {
      if (attempt === 2) {
        console.log(`[lfs] ${urlPath}: ${e.message}`);
        if (!res.headersSent) res.writeHead(502, { "Content-Type": "text/plain", "Access-Control-Allow-Origin": "*" });
        res.end("game data host is not reachable");
      }
    }
  }
}

async function serveGameFile(req, res, urlPath) {
  if (urlPath.endsWith("/")) { res.writeHead(404); return res.end(); }
  const file = cachePath(urlPath);
  let st;
  try { st = await fsp.stat(file); } catch {}
  if (st && st.isFile()) return sendFileRange(req, res, file, st.size, "application/octet-stream");
  if (LFS_BASE !== "") return proxyGameFile(req, res, urlPath);
  // remote turned off: report the missing file once and answer 404
  if (!missingLogged.has(urlPath)) {
    missingLogged.add(urlPath);
    console.log(`[cache] MISSING ${urlPath} (not in local cache; run "node mirror.mjs" to add game files)`);
  }
  res.writeHead(404, { "Content-Type": "text/plain", "Access-Control-Allow-Origin": "*" });
  res.end("not in local cache");
}

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (urlPath.startsWith("/mm/")) { await handleMmHttp(req, res, urlPath); return; }
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end(); }
    if (isGameFile(urlPath)) return serveGameFile(req, res, urlPath);
    return serveStatic(req, res, urlPath);
  } catch (e) {
    console.error("[error]", req.url, e);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

// local matchmaking + match rooms on the same port (/mm)
const mm = createMmWebSocketServer();
server.on("upgrade", (req, socket, head) => {
  if (req.url && req.url.startsWith("/mm/")) mm.handleUpgrade(req, socket, head);
  else socket.destroy();
});

server.listen(PORT, HOST, () => {
  console.log(`Rocket League local clone: http://${HOST}:${PORT}/`);
  console.log(`client dir: ${SITE}`);
  console.log(`game files: ${CACHE}, then ${LFS_BASE !== null ? (LFS_BASE || "no remote (RL_LFS_BASE is empty)") : `split (${RL1}, ${RL2})`}`);
  console.log(`multiplayer server: http://${HOST}:${PORT}/mm (same protocol as the port's worker)`);
});
