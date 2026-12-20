import { afterAll, beforeAll, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { promises as fsp } from "node:fs";
import os from "node:os";
import path from "node:path";

let dir: string;
let mod: typeof import("./stelenaStore");
let realFetch: typeof fetch;

type StoredFile = {
  id: string;
  name: string;
  bytes: Buffer;
};

const files = new Map<string, StoredFile>();
let nextId = 100000000000000000n;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function parseName(name: string) {
  const m = /^mapi_([A-Za-z0-9_-]+)_([a-f0-9]{8,32})_(\d+)of(\d+)_([A-Za-z0-9_-]+)\.bin$/.exec(name);
  if (!m) return null;
  const contentType = Buffer.from(m[5], "base64url").toString("utf8");
  return {
    key: m[1],
    upload: m[2],
    part: Number(m[3]),
    total: Number(m[4]),
    contentType,
  };
}

beforeAll(async () => {
  dir = await fsp.mkdtemp(path.join(os.tmpdir(), "stelena-store-"));
  process.env.STELENA_BASE = "https://stelena.test";
  process.env.STELENA_API_KEY = "service-secret";
  process.env.STELENA_STORE_KEY = randomBytes(32).toString("base64");
  process.env.STELENA_STORE_CHUNK_BYTES = String(64 * 1024);
  mod = await import("./stelenaStore");

  realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method || "GET";
    const headers = new Headers(init?.headers);
    if (headers.get("x-api-key") !== "service-secret") return json({ ok: false }, 401);

    if (method === "POST" && url.pathname === "/pchat/files") {
      const body = Buffer.from(await new Response(init?.body as RequestInit["body"]).arrayBuffer());
      const upload = url.searchParams.get("upload") || "legacy";
      const part = Number(url.searchParams.get("part") || "1");
      const total = Number(url.searchParams.get("total") || "1");
      const type = url.searchParams.get("type") || "application/octet-stream";
      const key = url.searchParams.get("key") || "";
      const id = String(nextId++);
      const name = `mapi_${key}_${upload}_${part}of${total}_${Buffer.from(type).toString("base64url")}.bin`;
      files.set(id, { id, name, bytes: body });
      return json({ ok: true, id, size: body.length });
    }

    if (method === "GET" && url.pathname === "/pchat/files/lookup") {
      const key = url.searchParams.get("key") || "";
      const byUpload = new Map<string, { contentType: string; parts: Map<number, string>; total: number }>();
      for (const file of [...files.values()].reverse()) {
        const meta = parseName(file.name);
        if (!meta || meta.key !== key) continue;
        let group = byUpload.get(meta.upload);
        if (!group) {
          group = { contentType: meta.contentType, parts: new Map(), total: meta.total };
          byUpload.set(meta.upload, group);
        }
        if (!group.parts.has(meta.part)) group.parts.set(meta.part, file.id);
      }
      for (const group of byUpload.values()) {
        if (group.parts.size !== group.total) continue;
        const parts: string[] = [];
        for (let part = 1; part <= group.total; part++) {
          const id = group.parts.get(part);
          if (!id) break;
          parts.push(id);
        }
        if (parts.length === group.total) {
          return json({ ok: true, contentType: group.contentType, parts });
        }
      }
      return json({ ok: false, error: "not_found" }, 404);
    }

    const fileMatch = /^\/pchat\/files\/(\d+)$/.exec(url.pathname);
    if (method === "GET" && fileMatch) {
      const file = files.get(fileMatch[1]);
      if (!file) return json({ ok: false, error: "not_found" }, 404);
      return new Response(new Uint8Array(file.bytes), {
        status: 200,
        headers: { "content-type": "application/octet-stream" },
      });
    }

    return new Response("not found", { status: 404 });
  }) as typeof fetch;
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  await fsp.rm(dir, { recursive: true, force: true });
  for (const key of [
    "STELENA_BASE",
    "STELENA_API_KEY",
    "STELENA_STORE_KEY",
    "STELENA_STORE_CHUNK_BYTES",
  ]) {
    delete process.env[key];
  }
});

test("a large file is encrypted, split into Stelena uploads and restored", async () => {
  const source = path.join(dir, "track.bin");
  const original = randomBytes(160 * 1024 + 17);
  await fsp.writeFile(source, original);

  await mod.stelenaPutFile("ytm/abcdefghijk", source, "audio/mp4");

  expect(files.size).toBe(3);
  for (const file of files.values()) {
    expect(file.name.startsWith("mapi_")).toBe(true);
    expect(file.bytes.equals(original)).toBe(false);
  }

  const res = await mod.stelenaGet("ytm/abcdefghijk");
  expect(res).not.toBeNull();
  expect(res!.headers.get("content-type")).toBe("audio/mp4");
  expect(res!.headers.get("content-length")).toBe(String(original.length));
  const restored = Buffer.from(await res!.arrayBuffer());
  expect(restored.equals(original)).toBe(true);
});

test("a small file round-trips and a missing key returns null", async () => {
  await mod.stelenaPut("art/0123456789abcdef", Buffer.from("cover-bytes"), "image/jpeg");
  const res = await mod.stelenaGet("art/0123456789abcdef");
  expect(res).not.toBeNull();
  expect(Buffer.from(await res!.arrayBuffer()).toString()).toBe("cover-bytes");
  expect(await mod.stelenaGet("art/does-not-exist")).toBeNull();
});
