// Lyra (lyra.zip) as a search and audio source.
//
// Lyra answers with its own catalogue format and returns HLS playlists for
// playback. Plutonium expects tracks in the MAPI client shape and a plain,
// range-seekable audio file, so this module maps Lyra tracks and joins the
// HLS init and media segments into one cached M4A before serving it.

import { promises as fsp } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { stelenaGet, stelenaPutFile } from "./stelenaStore";
import { LruCache } from "./lruCache";

const DEFAULT_BASE = "https://lyra.zip";
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

/** Base URL to talk to. LYRA_BASE can point at a mirror or a local test. */
export function lyraBase(): string {
  const raw = (process.env.LYRA_BASE || DEFAULT_BASE).trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(raw) ? raw : DEFAULT_BASE;
}

export function lyraConfigured(): boolean {
  return lyraBase().length > 0;
}

function timeoutMs(): number {
  const n = Number(process.env.LYRA_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : 15_000;
}

function cacheDir(): string {
  return process.env.LYRA_CACHE_DIR || path.join(process.cwd(), "data", "lyra-cache");
}

export function lyraCacheDir(): string {
  return cacheDir();
}

export interface LyraTrack {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  cover?: string;
  duration?: number;
}

export interface LyraArtist {
  id: string;
  name: string;
  avatar?: string;
  banner?: string;
  bio?: string;
  link?: string;
  topTracks: LyraTrack[];
}

export interface LyraHome {
  popular: LyraTrack[];
  newTracks: LyraTrack[];
  shelves: { title: string; tracks: LyraTrack[] }[];
}

export interface LyraStreamInfo {
  url: string;
  preset?: string;
  quality?: string;
  mime?: string;
  expiresAt?: number;
}

const SEARCH_LIMIT_MAX = 100;

/** Lyra track ids are SoundCloud ids; keep path-safe for the cache filename. */
export function isLyraTrackId(id: string): boolean {
  return /^[A-Za-z0-9_-]{1,128}$/.test(id);
}

function cleanTrack(raw: unknown): LyraTrack | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  const id =
    typeof t.id === "string" || typeof t.id === "number" ? String(t.id).trim() : "";
  const title = typeof t.title === "string" ? t.title.trim() : "";
  if (!id || !title || !isLyraTrackId(id)) return null;
  return {
    id,
    title,
    artist: typeof t.artist === "string" ? t.artist : "",
    artistId:
      typeof t.artistId === "string" || typeof t.artistId === "number"
        ? String(t.artistId)
        : undefined,
    cover: typeof t.cover === "string" ? t.cover : undefined,
    duration:
      typeof t.duration === "number" && Number.isFinite(t.duration)
        ? Math.max(0, Math.round(t.duration))
        : undefined,
  };
}

function cleanTracks(raw: unknown): LyraTrack[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(cleanTrack).filter((t): t is LyraTrack => t !== null);
}

function cleanHome(raw: unknown): LyraHome {
  const data = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const shelves = Array.isArray(data.shelves)
    ? data.shelves
        .map((rawShelf) => {
          if (!rawShelf || typeof rawShelf !== "object") return null;
          const shelf = rawShelf as Record<string, unknown>;
          const title = typeof shelf.title === "string" ? shelf.title.trim() : "";
          const tracks = cleanTracks(shelf.tracks);
          return title && tracks.length ? { title, tracks } : null;
        })
        .filter((s): s is { title: string; tracks: LyraTrack[] } => s !== null)
    : [];
  return {
    popular: cleanTracks(data.popular),
    newTracks: cleanTracks(data.newTracks),
    shelves,
  };
}

async function fetchJson<T>(url: string, what: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      "User-Agent": BROWSER_UA,
      Accept: "application/json, */*",
      "Accept-Language": "en-US,en;q=0.9",
    },
    signal: AbortSignal.timeout(timeoutMs()),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`Lyra ${what} HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

function decodeBase64Url(value: string): string {
  const padded = value
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(value.length / 4) * 4, "=");
  try {
    return Buffer.from(padded, "base64").toString("utf8").trim();
  } catch {
    return "";
  }
}

/** Turn Lyra's /api/music/img?u=<base64> cover proxy into the original image
 * URL, so MAPI's own art proxy can cache and serve it. */
export function lyraArtworkUrl(raw: string | undefined | null): string {
  const value = (raw ?? "").trim();
  if (!value) return "";
  let url: URL;
  try {
    url = new URL(value, `${lyraBase()}/`);
  } catch {
    return "";
  }
  if (url.pathname === "/api/music/img") {
    const encoded = url.searchParams.get("u");
    if (!encoded) return "";
    const decoded = decodeBase64Url(encoded);
    return /^https?:\/\//i.test(decoded) ? decoded : "";
  }
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("/")) return `${lyraBase()}${value}`;
  return "";
}

const searchCache = new LruCache<LyraTrack[]>("lyraSearch", 2000, 30 * 60_000);
const searchInFlight = new Map<string, Promise<LyraTrack[]>>();

export async function lyraSearch(query: string, limit: number): Promise<LyraTrack[]> {
  const q = query.trim();
  if (!q) return [];
  const capped = Math.min(SEARCH_LIMIT_MAX, Math.max(1, limit));
  const key = q.toLowerCase();
  const cacheKey = `${key}|${capped}`;
  const hit = searchCache.get(cacheKey);
  if (hit) return hit;
  const running = searchInFlight.get(cacheKey);
  if (running) return running;

  const job = (async () => {
    const url = new URL("/api/music/search", `${lyraBase()}/`);
    url.searchParams.set("q", q);
    const data = await fetchJson<{ tracks?: unknown }>(url.toString(), "search");
    const tracks = cleanTracks(data.tracks).slice(0, capped);
    searchCache.set(cacheKey, tracks);
    return tracks;
  })();
  searchInFlight.set(cacheKey, job);
  job.catch(() => {}).finally(() => searchInFlight.delete(cacheKey));
  return job;
}

const homeCache = new LruCache<LyraHome>("lyraHome", 20, 5 * 60_000);
const homeInFlight = new Map<string, Promise<LyraHome>>();

export async function lyraHome(): Promise<LyraHome> {
  const base = lyraBase();
  const hit = homeCache.get(base);
  if (hit) return hit;
  const running = homeInFlight.get(base);
  if (running) return running;

  const job = (async () => {
    const url = new URL("/api/music/home", `${base}/`).toString();
    const home = cleanHome(await fetchJson<unknown>(url, "home"));
    homeCache.set(base, home);
    return home;
  })();
  homeInFlight.set(base, job);
  job.catch(() => {}).finally(() => homeInFlight.delete(base));
  return job;
}

async function lyraStreamInfo(id: string): Promise<LyraStreamInfo> {
  if (!isLyraTrackId(id)) throw new Error("invalid Lyra track id");
  const url = new URL("/api/music/stream", `${lyraBase()}/`);
  url.searchParams.set("id", id);
  const data = await fetchJson<Partial<LyraStreamInfo>>(url.toString(), "stream");
  if (typeof data.url !== "string" || !data.url.trim()) {
    throw new Error("Lyra stream response has no playlist URL");
  }
  return {
    url: data.url,
    preset: data.preset,
    quality: data.quality,
    mime: data.mime,
    expiresAt: data.expiresAt,
  };
}

interface LyraPlaylist {
  init: string | null;
  segments: string[];
}

function parsePlaylist(text: string, playlistUrl: string): LyraPlaylist {
  let init: string | null = null;
  const segments: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("#EXT-X-MAP:")) {
      const match = /URI="([^"]+)"/.exec(line);
      if (match) init = new URL(match[1], playlistUrl).toString();
    } else if (!line.startsWith("#")) {
      segments.push(new URL(line, playlistUrl).toString());
    }
  }
  return { init, segments };
}

async function fetchSegment(url: string): Promise<Buffer> {
  const res = await fetch(url, {
    headers: {
      "User-Agent": BROWSER_UA,
      Accept: "*/*",
      Referer: `${lyraBase()}/`,
    },
    signal: AbortSignal.timeout(timeoutMs()),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`Lyra segment HTTP ${res.status}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

/** Pull Lyra's HLS playlist and write init + media segments as one M4A.
 * Batches keep a few segments in memory and preserve their order on disk. */
async function downloadLyraAudio(id: string): Promise<string> {
  const info = await lyraStreamInfo(id);
  const playlistUrl = new URL(info.url, `${lyraBase()}/`).toString();
  const playlistRes = await fetch(playlistUrl, {
    headers: {
      "User-Agent": BROWSER_UA,
      Accept: "application/vnd.apple.mpegurl, */*",
      Referer: `${lyraBase()}/`,
    },
    signal: AbortSignal.timeout(timeoutMs()),
  });
  if (!playlistRes.ok) {
    await playlistRes.body?.cancel().catch(() => {});
    throw new Error(`Lyra playlist HTTP ${playlistRes.status}`);
  }
  const playlist = parsePlaylist(await playlistRes.text(), playlistUrl);
  if (playlist.segments.length === 0) throw new Error("Lyra playlist has no segments");

  const urls = [...(playlist.init ? [playlist.init] : []), ...playlist.segments];
  const dir = cacheDir();
  await fsp.mkdir(dir, { recursive: true });
  const tag = crypto.randomBytes(4).toString("hex");
  const tmp = path.join(dir, `${id}.${tag}.tmp.m4a`);
  const final = path.join(dir, `${id}.m4a`);
  const handle = await fsp.open(tmp, "w");
  try {
    const batchSize = 4;
    for (let i = 0; i < urls.length; i += batchSize) {
      const batch = urls.slice(i, i + batchSize);
      const chunks = await Promise.all(batch.map(fetchSegment));
      for (const chunk of chunks) {
        if (chunk.length) await handle.write(chunk);
      }
    }
  } catch (err) {
    await handle.close().catch(() => {});
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
  await handle.close();
  const st = await fsp.stat(tmp).catch(() => null);
  if (!st || st.size === 0) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw new Error("Lyra download produced no audio");
  }
  await fsp.rename(tmp, final);
  stelenaPutFile(`lyra/${id}`, final, "audio/mp4").catch((err) =>
    console.warn(
      `[lyra] copying ${id} to Stelena failed:`,
      err instanceof Error ? err.message : err,
    ),
  );
  return final;
}

async function fromStore(id: string): Promise<string | null> {
  const res = await stelenaGet(`lyra/${id}`);
  if (!res?.body) return null;
  const dir = cacheDir();
  await fsp.mkdir(dir, { recursive: true });
  const tag = crypto.randomBytes(4).toString("hex");
  const tmp = path.join(dir, `${id}.${tag}.tmp.m4a`);
  const final = path.join(dir, `${id}.m4a`);
  try {
    const sink = Bun.file(tmp).writer();
    let written = 0;
    for await (const chunk of res.body) {
      sink.write(chunk);
      written += chunk.byteLength;
    }
    await sink.end();
    const expected = Number(res.headers.get("content-length"));
    if (expected && written !== expected) {
      throw new Error(`got ${written} of ${expected} bytes`);
    }
    await fsp.rename(tmp, final);
    return final;
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    console.warn(
      `[lyra] pulling ${id} from Stelena failed:`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}

const pending = new Map<string, Promise<string>>();

function download(id: string): Promise<string> {
  const existing = pending.get(id);
  if (existing) return existing;
  const job = fromStore(id).then((file) => file ?? downloadLyraAudio(id));
  pending.set(id, job);
  job.catch(() => {}).finally(() => pending.delete(id));
  return job;
}

/** A completed cache entry for `id`, or null. Partial downloads stay under a
 * `.tmp.` name and are never returned here. */
export async function lyraCachedFile(id: string): Promise<string | null> {
  if (!isLyraTrackId(id)) return null;
  const file = path.join(cacheDir(), `${id}.m4a`);
  try {
    const st = await fsp.stat(file);
    return st.isFile() && st.size > 0 ? file : null;
  } catch {
    return null;
  }
}

/** A complete local M4A for `id`, pulling it from Stelena or assembling it
 * from Lyra's HLS playlist when it is not on disk yet. */
export async function lyraAudioFile(id: string): Promise<string> {
  if (!isLyraTrackId(id)) throw new Error("invalid Lyra track id");
  return (await lyraCachedFile(id)) ?? (await download(id));
}
