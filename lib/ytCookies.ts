// Cookie source helpers for YouTube: parse what the user pastes (Netscape
// cookies.txt, a raw Cookie header, or a JSON export), save it as a Netscape
// file, and hand it to yt-dlp and innertube.

import { existsSync, promises as fsp } from "node:fs";
import path from "node:path";

const MAX_SOURCE_BYTES = 512 * 1024;
const FILE_HEADER = "# Netscape HTTP Cookie File\n# Saved by the MAPI cookie test page\n\n";
const YT_DOMAIN_RE = /(^|\.)(youtube\.com|google\.com)$/i;
const HEADER_DOMAIN_RE = /(^|\.)(www\.|music\.)?youtube\.com$/i;

type CookieRow = {
  domain: string;
  includeSubdomains: boolean;
  cookiePath: string;
  secure: boolean;
  expires: number;
  name: string;
  value: string;
};

export class CookieSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CookieSourceError";
  }
}

/** The cookie file yt-dlp reads. On Render this is the same path the old
 * yt-dlp.conf hard-coded, because the process runs from the project root. */
export function ytCookieFile(): string {
  const configured = (process.env.YTM_COOKIE_FILE || "").trim();
  return configured ? path.resolve(configured) : path.join(process.cwd(), "yt-cookies.txt");
}

/** Extra yt-dlp arguments for the saved cookies, or [] when none are saved. */
export function ytCookieArgs(): string[] {
  const file = ytCookieFile();
  return existsSync(file) ? ["--cookies", file] : [];
}

function oneYearFromNow(): number {
  return Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60;
}

function parseNetscape(text: string): CookieRow[] {
  const rows: CookieRow[] = [];
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#HttpOnly_")) line = line.slice("#HttpOnly_".length);
    else if (line.startsWith("#")) continue;

    const parts = line.split("\t");
    if (parts.length < 7) continue;
    const domain = parts[0].trim();
    const name = parts[5].trim();
    if (!domain || !name || !YT_DOMAIN_RE.test(domain)) continue;
    const expires = Number(parts[4]);
    rows.push({
      domain,
      includeSubdomains: parts[1].trim().toUpperCase() === "TRUE",
      cookiePath: parts[2].trim() || "/",
      secure: parts[3].trim().toUpperCase() === "TRUE",
      expires: Number.isFinite(expires) && expires > 0 ? Math.floor(expires) : oneYearFromNow(),
      name,
      value: parts.slice(6).join("\t"),
    });
  }
  return rows;
}

function parseHeader(text: string): CookieRow[] {
  const rows: CookieRow[] = [];
  const expires = oneYearFromNow();
  const body = text.replace(/^\s*cookie\s*:/i, "");
  for (const chunk of body.split(/[;\r\n]+/)) {
    const item = chunk.trim();
    if (!item || item.startsWith("$")) continue;
    const eq = item.indexOf("=");
    if (eq <= 0) continue;
    const name = item.slice(0, eq).trim();
    const value = item.slice(eq + 1).trim();
    if (!name || /\s/.test(name)) continue;
    rows.push({
      domain: ".youtube.com",
      includeSubdomains: true,
      cookiePath: "/",
      secure: true,
      expires,
      name,
      value,
    });
  }
  return rows;
}

function parseJson(text: string): CookieRow[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new CookieSourceError("That looks like JSON, but it could not be parsed.");
  }
  const list = Array.isArray(data)
    ? data
    : Array.isArray((data as { cookies?: unknown } | null)?.cookies)
      ? (data as { cookies: unknown[] }).cookies
      : null;
  if (!list) throw new CookieSourceError("JSON must be a list of cookies.");

  const rows: CookieRow[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const c = entry as Record<string, unknown>;
    const name = typeof c.name === "string" ? c.name.trim() : "";
    const value = typeof c.value === "string" ? c.value : "";
    if (!name) continue;
    const domain = typeof c.domain === "string" && c.domain.trim() ? c.domain.trim() : ".youtube.com";
    if (!YT_DOMAIN_RE.test(domain)) continue;
    const exp = Number(c.expirationDate ?? c.expires ?? 0);
    rows.push({
      domain,
      includeSubdomains: domain.startsWith("."),
      cookiePath: typeof c.path === "string" && c.path ? c.path : "/",
      secure: c.secure !== false,
      expires: Number.isFinite(exp) && exp > 0 ? Math.floor(exp) : oneYearFromNow(),
      name,
      value,
    });
  }
  return rows;
}

function dedupe(rows: CookieRow[]): CookieRow[] {
  const map = new Map<string, CookieRow>();
  for (const row of rows) map.set(`${row.domain}|${row.cookiePath}|${row.name}`, row);
  return [...map.values()];
}

/** Parse pasted cookies. Returns only YouTube and Google domains. */
export function parseCookieSource(source: string): CookieRow[] {
  const text = source.trim();
  if (!text || Buffer.byteLength(text, "utf8") > MAX_SOURCE_BYTES) return [];

  let rows: CookieRow[];
  if (text.startsWith("[") || text.startsWith("{")) {
    rows = parseJson(text);
  } else if (text.split(/\r?\n/).some((line) => line.includes("\t") && line.split("\t").length >= 7)) {
    rows = parseNetscape(text);
  } else {
    rows = parseHeader(text);
  }
  return dedupe(rows);
}

export type CookieSummary = {
  path: string;
  exists: boolean;
  count: number;
  updatedAt: string | null;
  names: string[];
  domains: string[];
};

export async function cookieSummary(): Promise<CookieSummary> {
  const file = ytCookieFile();
  try {
    const [stat, text] = await Promise.all([fsp.stat(file), fsp.readFile(file, "utf8")]);
    const rows = parseNetscape(text);
    return {
      path: file,
      exists: true,
      count: rows.length,
      updatedAt: stat.mtime.toISOString(),
      names: [...new Set(rows.map((row) => row.name))].slice(0, 80),
      domains: [...new Set(rows.map((row) => row.domain))],
    };
  } catch {
    return { path: file, exists: false, count: 0, updatedAt: null, names: [], domains: [] };
  }
}

async function writeCookieRows(rows: CookieRow[]): Promise<string> {
  const file = ytCookieFile();
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const lines = rows.map((row) =>
    [
      row.domain,
      row.includeSubdomains ? "TRUE" : "FALSE",
      row.cookiePath,
      row.secure ? "TRUE" : "FALSE",
      String(row.expires),
      row.name,
      row.value,
    ].join("\t"),
  );
  await fsp.writeFile(file, `${FILE_HEADER}${lines.join("\n")}\n`, { mode: 0o600 });
  return file;
}

export async function saveYtCookies(source: string): Promise<CookieSummary> {
  if (Buffer.byteLength(source, "utf8") > MAX_SOURCE_BYTES) {
    throw new CookieSourceError("Cookie source is too large (maximum 512 KB).");
  }
  const rows = parseCookieSource(source);
  if (!rows.length) {
    throw new CookieSourceError(
      "No cookies found. Paste a Cookie header, a Netscape cookies.txt file, or a JSON cookie export.",
    );
  }

  await writeCookieRows(rows);
  return cookieSummary();
}

/** Decode YTM_COOKIES_B64 into the cookie file at boot, for hosts with an
 * ephemeral disk such as Render. Accepts base64 of any cookie source format. */
export async function loadYtCookiesFromEnv(): Promise<{ loaded: boolean; count: number; path: string }> {
  const file = ytCookieFile();
  const raw = (process.env.YTM_COOKIES_B64 || "").trim();
  if (!raw) return { loaded: false, count: 0, path: file };

  let rows: CookieRow[] = [];
  try {
    const decoded = Buffer.from(raw.replace(/\s+/g, ""), "base64").toString("utf8").trim();
    rows = decoded ? parseCookieSource(decoded) : [];
  } catch {
    rows = [];
  }
  if (!rows.length) {
    console.warn("[cookies] YTM_COOKIES_B64 is set but has no usable YouTube cookies");
    return { loaded: false, count: 0, path: file };
  }

  await writeCookieRows(rows);
  return { loaded: true, count: rows.length, path: file };
}

export async function clearYtCookies(): Promise<void> {
  await fsp.rm(ytCookieFile(), { force: true });
}

/** Cookie header for innertube requests to YouTube, or null without cookies. */
export async function ytCookieHeader(): Promise<string | null> {
  try {
    const rows = parseNetscape(await fsp.readFile(ytCookieFile(), "utf8"));
    const now = Math.floor(Date.now() / 1000);
    const live = new Map<string, string>();
    for (const row of rows) {
      if (!HEADER_DOMAIN_RE.test(row.domain)) continue;
      if (row.expires > 0 && row.expires <= now) continue;
      live.set(row.name, row.value);
    }
    if (!live.size) return null;
    return [...live.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
  } catch {
    return null;
  }
}
