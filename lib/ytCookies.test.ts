import { afterEach, beforeEach, expect, test } from "bun:test";
import { promises as fsp } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  clearYtCookies,
  cookieSummary,
  loadYtCookiesFromEnv,
  parseCookieSource,
  saveYtCookies,
  ytCookieArgs,
  ytCookieHeader,
} from "./ytCookies";

let dir = "";
let previous = "";
let previousB64 = "";

beforeEach(async () => {
  dir = await fsp.mkdtemp(path.join(os.tmpdir(), "mapi-cookies-test-"));
  previous = process.env.YTM_COOKIE_FILE ?? "";
  previousB64 = process.env.YTM_COOKIES_B64 ?? "";
  process.env.YTM_COOKIE_FILE = path.join(dir, "yt-cookies.txt");
  delete process.env.YTM_COOKIES_B64;
});

afterEach(async () => {
  if (previous) process.env.YTM_COOKIE_FILE = previous;
  else delete process.env.YTM_COOKIE_FILE;
  if (previousB64) process.env.YTM_COOKIES_B64 = previousB64;
  else delete process.env.YTM_COOKIES_B64;
  await fsp.rm(dir, { recursive: true, force: true });
});

test("a raw Cookie header becomes youtube.com cookies", () => {
  const rows = parseCookieSource("Cookie: SID=abc=123; HSID=xyz; __Secure-3PSID=secret");
  expect(rows).toHaveLength(3);
  expect(rows[0]).toMatchObject({ domain: ".youtube.com", name: "SID", value: "abc=123", secure: true });
  expect(rows[1]).toMatchObject({ name: "HSID", value: "xyz" });
});

test("a Netscape cookie file keeps its domains and skips other sites", () => {
  const text = [
    "# Netscape HTTP Cookie File",
    ".youtube.com\tTRUE\t/\tTRUE\t4102444800\tSID\tyt",
    "#HttpOnly_.google.com\tTRUE\t/\tTRUE\t4102444800\tSAPISID\tgg",
    "example.com\tFALSE\t/\tFALSE\t0\tfoo\tbar",
  ].join("\n");
  const rows = parseCookieSource(text);
  expect(rows.map((r) => `${r.domain}:${r.name}`)).toEqual([".youtube.com:SID", ".google.com:SAPISID"]);
});

test("a JSON cookie export is accepted", () => {
  const text = JSON.stringify([
    { domain: ".youtube.com", name: "SID", value: "yt", expirationDate: 4102444800, secure: true, path: "/" },
    { domain: "example.com", name: "foo", value: "bar" },
  ]);
  const rows = parseCookieSource(text);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ domain: ".youtube.com", name: "SID", expires: 4102444800 });
});

test("saved cookies are written as Netscape, summarized, and build a header", async () => {
  const summary = await saveYtCookies("SID=yt; HSID=gh");
  expect(summary).toMatchObject({ path: path.join(dir, "yt-cookies.txt"), exists: true, count: 2 });
  const text = await fsp.readFile(summary.path, "utf8");
  expect(text.startsWith("# Netscape HTTP Cookie File")).toBe(true);
  expect(text).toContain(".youtube.com\tTRUE\t/\tTRUE\t");

  expect(ytCookieArgs()).toEqual(["--cookies", summary.path]);
  const header = await ytCookieHeader();
  expect(header).toContain("SID=yt");
  expect(header).toContain("HSID=gh");

  await clearYtCookies();
  expect(await cookieSummary()).toMatchObject({ exists: false, count: 0 });
  expect(ytCookieArgs()).toEqual([]);
  expect(await ytCookieHeader()).toBeNull();
});

test("empty or junk sources are rejected", async () => {
  await expect(saveYtCookies("")).rejects.toThrow("No cookies found");
  await expect(saveYtCookies("not a cookie")).rejects.toThrow("No cookies found");
});

test("YTM_COOKIES_B64 is decoded into the cookie file at boot", async () => {
  process.env.YTM_COOKIES_B64 = Buffer.from("SID=yt; HSID=gh", "utf8").toString("base64");
  const loaded = await loadYtCookiesFromEnv();
  expect(loaded).toMatchObject({ loaded: true, count: 2, path: path.join(dir, "yt-cookies.txt") });
  expect(await ytCookieHeader()).toContain("SID=yt");

  const netscape = [
    "# Netscape HTTP Cookie File",
    ".youtube.com\tTRUE\t/\tTRUE\t4102444800\tSID\tyt",
  ].join("\n");
  process.env.YTM_COOKIES_B64 = Buffer.from(netscape, "utf8").toString("base64");
  const loadedNetscape = await loadYtCookiesFromEnv();
  expect(loadedNetscape).toMatchObject({ loaded: true, count: 1 });

  delete process.env.YTM_COOKIES_B64;
  expect((await loadYtCookiesFromEnv()).loaded).toBe(false);
});
