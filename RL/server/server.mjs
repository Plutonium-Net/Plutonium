// Local server for the Rocket League web port clone.
// Self-contained: it serves the page and static files from ../client and the
// game files from ./cache only. It never contacts another host; a file that
// is not in cache answers 404. (mirror.mjs is the one-time tool that fills
// ./cache from the internet when run by hand.)
// Also runs the local multiplayer server at /mm (mm.mjs).
import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { handleMmHttp, createMmWebSocketServer } from "./mm.mjs";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.join(ROOT, "..", "client");
const CACHE = path.join(ROOT, "cache");
const PORT = Number(process.env.RL_PORT) || 8787;
const HOST = "127.0.0.1";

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

async function serveGameFile(req, res, urlPath) {
  if (urlPath.endsWith("/")) { res.writeHead(404); return res.end(); }
  const file = cachePath(urlPath);
  let st;
  try { st = await fsp.stat(file); } catch {}
  if (!st || !st.isFile()) {
    // no internet fallback: report the missing file once and answer 404
    if (!missingLogged.has(urlPath)) {
      missingLogged.add(urlPath);
      console.log(`[cache] MISSING ${urlPath} (not in local cache; run "node mirror.mjs" to add game files)`);
    }
    res.writeHead(404, { "Content-Type": "text/plain", "Access-Control-Allow-Origin": "*" });
    return res.end("not in local cache");
  }
  sendFileRange(req, res, file, st.size, "application/octet-stream");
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
  console.log(`game files: ${CACHE} (served from disk only; missing files answer 404)`);
  console.log(`multiplayer server: http://${HOST}:${PORT}/mm (same protocol as the port's worker)`);
});
