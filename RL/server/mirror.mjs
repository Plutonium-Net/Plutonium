// Download every game file into ./cache so the game runs from disk alone.
// Files are read from MIRROR_UPSTREAM (the LFS copy,
// https://lfs.plutoniumnet.work, by default) or from the original R2 host
// when MIRROR_UPSTREAM is set to https://pub-b14bfbc58a3a4e4cadd0d6491f2db5dd.r2.dev.
//
// The page reads the file list from data-sclazy/index-v2.txt (and, with
// ?sclazy=0, from data/index-v2.txt). Almost every file block comes from
// data/<id>[.<part>]; the shader cache and shader store come from
// data-sclazy/. The game code comes from r2-gz-c22/. This script walks the
// lists and fetches every object the page can ask for.
//
// Run:  node mirror.mjs        (safe to stop and run again: saved files are skipped)
import fs from "node:fs";
import fsp from "node:fs/promises";
import https from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(ROOT, "cache");
const UPSTREAM = (process.env.MIRROR_UPSTREAM || "https://lfs.plutoniumnet.work").replace(/\/+$/, "");
const CONCURRENCY = Number(process.env.MIRROR_CONCURRENCY) || 8;
const BLOCK = 1 << 20;
const WASM_PARTS = 14;

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const cachePath = p => path.join(CACHE, p);

async function getText(urlPath) {
  const dest = cachePath(urlPath);
  try { return await fsp.readFile(dest, "utf8"); } catch {}
  const r = await fetch(UPSTREAM + urlPath);
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${urlPath}`);
  const text = await r.text();
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  await fsp.writeFile(dest, text);
  return text;
}

function parseIndex(text) {
  const lines = text.split(/\r?\n/);
  const head = lines[0].split(" ");
  if (head[0] !== "uewasm-files") throw new Error("bad index file");
  const partSize = Number(head[2]) || 16 << 20;
  const entries = [];
  for (const line of lines.slice(1)) {
    if (!line) continue;
    const [size, , flags, file, blocks] = line.split("\t");
    entries.push({ size: Number(size), flags, file, blocks: blocks || "" });
  }
  return { partSize, entries };
}

// Which objects hold each block of one file, and in which part.
function partCount(e, partSize) {
  if (e.flags === "1") return 0;                 // stub: the page fills it with zeros itself
  if (e.flags !== "2") return Math.max(1, Math.ceil(e.size / partSize));
  let part = 0, used = 0;
  for (const x of e.blocks.split(",")) {
    const len = parseInt(x, 16);
    if (used && used + len > partSize) { part++; used = 0; }
    used += len;
  }
  return part + 1;
}

function addFile(jobs, base, id, e, partSize) {
  const n = partCount(e, partSize);
  for (let p = 0; p < n; p++) jobs.push(`${base}${p ? `${id}.${p}` : id}`);
}

async function main() {
  await fsp.mkdir(CACHE, { recursive: true });
  const dataIndex = parseIndex(await getText("data/index-v2.txt"));
  const lazyIndex = parseIndex(await getText("data-sclazy/index-v2.txt"));

  const jobs = [];
  // normal file blocks: every non-stub file of the normal index
  dataIndex.entries.forEach((e, id) => addFile(jobs, "data/", id, e, dataIndex.partSize));
  // on-demand shader cache + shader code store: swapped to data-sclazy/ by the page
  const swapIds = [10531, 21128];
  for (const id of swapIds) {
    if (lazyIndex.entries[id]) addFile(jobs, "data-sclazy/", id, lazyIndex.entries[id], lazyIndex.partSize);
  }
  // game code parts
  for (let i = 0; i < WASM_PARTS; i++) jobs.push(`r2-gz-c22/game.wasm.${i}.gz`);

  const total = jobs.length;
  log(`mirror: ${total} objects to cache in ${CACHE}`);
  let done = 0, skipped = 0, failed = 0, bytes = 0;
  const start = Date.now();
  const errors = [];
  let next = 0, lastReport = 0;

  // plain https download to a temp file (node:fetch's undici parser can crash a long run)
  function downloadTo(url, tmp) {
    return new Promise((resolve, reject) => {
      const req = https.get(url, res => {
        if (res.statusCode !== 200) {
          res.resume();
          const e = new Error(`HTTP ${res.statusCode}`);
          e.status = res.statusCode;
          return reject(e);
        }
        const ws = fs.createWriteStream(tmp);
        let n = 0;
        res.on("data", c => { n += c.length; });
        let settled = false;
        const fail = e => { if (settled) return; settled = true; ws.destroy(); reject(e); };
        res.on("error", fail);
        res.on("aborted", () => fail(new Error("response aborted")));
        ws.on("error", fail);
        ws.on("finish", () => {
          if (settled) return;
          settled = true;
          if (!res.complete) return reject(new Error("response not complete"));
          resolve(n);
        });
        res.pipe(ws);
      });
      req.setTimeout(45000, () => req.destroy(new Error("timeout")));
      req.on("error", e => reject(e));
    });
  }

  async function fetchOne(urlPath) {
    const dest = cachePath(urlPath);
    try { const st = await fsp.stat(dest); if (st.isFile() && st.size > 0) return 0; } catch {}
    const tmp = `${dest}.part-${process.pid}`;
    for (let attempt = 1; attempt <= 6; attempt++) {
      try {
        await fsp.mkdir(path.dirname(dest), { recursive: true });
        const n = await downloadTo(UPSTREAM + "/" + urlPath, tmp);
        if (n <= 0) throw new Error("empty response");
        await fsp.rename(tmp, dest);
        return n;
      } catch (e) {
        await fsp.rm(tmp, { force: true }).catch(() => {});
        if (e.status === 404) return -404;
        if (attempt === 6) throw e;
        await new Promise(r => setTimeout(r, 500 * 2 ** attempt));
      }
    }
  }

  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= jobs.length) return;
      const urlPath = jobs[i];
      let res;
      try { res = await fetchOne(urlPath); }
      catch (e) { failed++; errors.push(`${urlPath}: ${e.message}`); done++; continue; }
      if (res === 0) skipped++;
      else if (res === -404) { failed++; errors.push(`${urlPath}: upstream 404`); }
      else bytes += res;
      done++;
      const now = Date.now();
      if (now - lastReport >= 10000 || done === total) {
        lastReport = now;
        const secs = (now - start) / 1000;
        const rate = bytes / secs;
        const remain = total - done;
        const eta = remain > 0 && done > skipped ? `${Math.round((secs / (done - skipped)) * remain / 60)} min` : "-";
        log(`progress ${done}/${total} files (${skipped} already saved), ${(bytes / 1073741824).toFixed(2)} GB this run, ${(rate / 1048576).toFixed(1)} MB/s, ${failed} failed, about ${eta} left`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  // final check: every expected object exists and is not empty
  let missing = [];
  for (const urlPath of jobs) {
    try { const st = await fsp.stat(cachePath(urlPath)); if (!st.isFile() || st.size === 0) missing.push(urlPath); }
    catch { missing.push(urlPath); }
  }
  log(`done: ${total - missing.length}/${total} objects in cache, ${missing.length} missing, ${failed} failed`);
  if (errors.length) log("errors:\n  " + errors.slice(0, 40).join("\n  "));
  if (missing.length) { log("missing:\n  " + missing.slice(0, 40).join("\n  ")); process.exitCode = 1; }
  else log("all game files are local now");
}

main().catch(e => { console.error(e); process.exit(1); });
