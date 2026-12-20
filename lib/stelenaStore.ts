// Permanent cache store backed by Stelena's encrypted pChat file routes.
//
// Stelena keeps files as Discord attachments in its private pChat channel. This
// client encrypts each file with AES-256-GCM, splits the bytes into chunks
// below Stelena's 10 MB upload limit, and posts each chunk with a hashed cache
// key, an upload id and a part number. A lookup asks Stelena for the newest
// complete upload of that key, then pulls the chunks back and decrypts them.

import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import { createReadStream, createWriteStream, promises as fsp } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { ConcurrencyGate, GateBusyError } from "./concurrencyGate";
import { readBodyAtMost } from "./readBodyAtMost";

const MAGIC = Buffer.from("PLU1");
const IV_BYTES = 12;
const TAG_BYTES = 16;
const OVERHEAD = MAGIC.length + IV_BYTES + TAG_BYTES;
const DEFAULT_CHUNK_BYTES = 8 * 1024 * 1024;
const DEFAULT_MAX_BYTES = 25 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 60_000;
const UPLOAD_TIMEOUT_MS = 120_000;

function baseUrl(): string | null {
  const raw = (process.env.STELENA_BASE || process.env.STELENA_URL || "")
    .trim()
    .replace(/\/+$/, "");
  return /^https?:\/\//i.test(raw) ? raw : null;
}

function apiKey(): string {
  return (process.env.STELENA_API_KEY || process.env.PCHAT_FILES_API_KEY || "").trim();
}

function decodeKey(raw: string): Buffer | null {
  const value = raw.trim();
  if (!value) return null;
  try {
    const key = /^[0-9a-fA-F]{64}$/.test(value)
      ? Buffer.from(value, "hex")
      : Buffer.from(value, "base64");
    return key.length === 32 ? key : null;
  } catch {
    return null;
  }
}

function storeKey(): Buffer | null {
  return decodeKey(process.env.STELENA_STORE_KEY || "");
}

export function stelenaStoreConfigured(): boolean {
  return !!(baseUrl() && apiKey() && storeKey());
}

function chunkBytes(): number {
  const n = Number(process.env.STELENA_STORE_CHUNK_BYTES);
  return Number.isFinite(n) && n >= 1024 ? Math.floor(n) : DEFAULT_CHUNK_BYTES;
}

function maxBytes(): number {
  const n = Number(process.env.STELENA_STORE_MAX_BYTES);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_MAX_BYTES;
}

function keyId(key: string, keyBuf: Buffer): string {
  return createHmac("sha256", keyBuf).update(key).digest("hex").slice(0, 32);
}

const storeGate = new ConcurrencyGate(1, 100);
const brokenKeys = new Map<string, number>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function request(
  url: string,
  init: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  let attempt = 0;
  for (;;) {
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status !== 429 || attempt >= 3) return res;
    const retryAfter = Number(res.headers.get("retry-after"));
    await res.body?.cancel().catch(() => {});
    await sleep(Math.min(Math.max(retryAfter * 1000 || 1000, 250), 5000));
    attempt++;
  }
}

async function encryptToTemp(source: string, key: Buffer): Promise<{ file: string; size: number }> {
  const tmp = path.join(
    os.tmpdir(),
    `mapi-stelena-${randomBytes(8).toString("hex")}.enc`,
  );
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const out = createWriteStream(tmp);
  try {
    await new Promise<void>((resolve, reject) => {
      out.once("open", () => resolve());
      out.once("error", reject);
    });
    out.write(MAGIC);
    out.write(iv);
    await pipeline(createReadStream(source), cipher, out);
    const tag = cipher.getAuthTag();
    await fsp.appendFile(tmp, tag);
    const st = await fsp.stat(tmp);
    return { file: tmp, size: st.size };
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

async function readSlice(file: string, offset: number, length: number): Promise<Buffer> {
  const handle = await fsp.open(file, "r");
  try {
    const buf = Buffer.allocUnsafe(length);
    let read = 0;
    while (read < length) {
      const result = await handle.read(buf, read, length - read, offset + read);
      if (result.bytesRead <= 0) break;
      read += result.bytesRead;
    }
    return read === length ? buf : buf.subarray(0, read);
  } finally {
    await handle.close();
  }
}

async function uploadPart(
  id: string,
  uploadId: string,
  part: number,
  total: number,
  contentType: string,
  bytes: Buffer,
): Promise<string> {
  const base = baseUrl();
  const key = apiKey();
  if (!base || !key) throw new Error("Stelena cache is not configured");
  const url = new URL(`${base}/pchat/files`);
  url.searchParams.set("key", id);
  url.searchParams.set("upload", uploadId);
  url.searchParams.set("part", String(part));
  url.searchParams.set("total", String(total));
  url.searchParams.set("type", contentType);

  const res = await request(
    url.toString(),
    {
      method: "POST",
      headers: {
        "x-api-key": key,
        "content-type": "application/octet-stream",
      },
      body: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    },
    UPLOAD_TIMEOUT_MS,
  );
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Stelena upload answered ${res.status}: ${text.slice(0, 200)}`);
  }
  const body = JSON.parse(text) as { ok?: boolean; id?: string };
  if (!body?.ok || !body.id) throw new Error("Stelena upload returned no file id");
  return String(body.id);
}

async function storeFile(key: string, source: string, contentType: string): Promise<void> {
  const keyBuf = storeKey();
  if (!keyBuf) throw new Error("Stelena cache is not configured");
  const st = await fsp.stat(source);
  if (!st.isFile() || st.size === 0) return;
  if (st.size > maxBytes()) {
    console.warn(
      `[stelena-store] skipping ${key}: ${st.size} bytes is over the ${maxBytes()} byte cap`,
    );
    return;
  }

  const id = keyId(key, keyBuf);
  const uploadId = randomBytes(6).toString("hex");
  const encrypted = await encryptToTemp(source, keyBuf);
  try {
    const chunk = chunkBytes();
    const total = Math.ceil(encrypted.size / chunk);
    for (let part = 1; part <= total; part++) {
      const offset = (part - 1) * chunk;
      const length = Math.min(chunk, encrypted.size - offset);
      const bytes = await readSlice(encrypted.file, offset, length);
      await uploadPart(id, uploadId, part, total, contentType, bytes);
    }
  } finally {
    await fsp.rm(encrypted.file, { force: true }).catch(() => {});
  }
}

async function putFile(key: string, file: string, type: string): Promise<void> {
  if (!stelenaStoreConfigured()) return;
  try {
    await storeGate.run(() => storeFile(key, file, type));
  } catch (err) {
    if (err instanceof GateBusyError) return;
    console.warn(
      `[stelena-store] put ${key} failed:`,
      err instanceof Error ? err.message : err,
    );
  }
}

export async function stelenaPutFile(
  key: string,
  file: string,
  type: string,
): Promise<void> {
  await putFile(key, file, type);
}

export async function stelenaPut(
  key: string,
  body: Buffer | Blob,
  type: string,
): Promise<void> {
  if (!stelenaStoreConfigured()) return;
  const tmp = path.join(
    os.tmpdir(),
    `mapi-stelena-body-${randomBytes(8).toString("hex")}`,
  );
  try {
    const bytes = Buffer.isBuffer(body) ? body : Buffer.from(await body.arrayBuffer());
    await fsp.writeFile(tmp, bytes);
    await putFile(key, tmp, type);
  } catch (err) {
    console.warn(
      `[stelena-store] put ${key} failed:`,
      err instanceof Error ? err.message : err,
    );
  } finally {
    await fsp.rm(tmp, { force: true }).catch(() => {});
  }
}

type Lookup = { contentType: string; parts: string[] };

async function lookupPart(id: string): Promise<Lookup | null> {
  const base = baseUrl();
  const key = apiKey();
  if (!base || !key) return null;
  const url = new URL(`${base}/pchat/files/lookup`);
  url.searchParams.set("key", id);
  const res = await request(url.toString(), {
    headers: { "x-api-key": key },
  });
  if (res.status === 404) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Stelena lookup answered ${res.status}: ${text.slice(0, 200)}`);
  }
  const body = JSON.parse(text) as {
    ok?: boolean;
    contentType?: string;
    parts?: unknown;
  };
  if (
    !body?.ok ||
    typeof body.contentType !== "string" ||
    !Array.isArray(body.parts) ||
    body.parts.length === 0
  ) {
    return null;
  }
  return {
    contentType: body.contentType,
    parts: body.parts.map((part) => String(part)),
  };
}

async function fetchStoredPart(id: string): Promise<Buffer | null> {
  const base = baseUrl();
  const key = apiKey();
  if (!base || !key) return null;
  const res = await request(`${base}/pchat/files/${encodeURIComponent(id)}`, {
    headers: { "x-api-key": key },
  });
  if (!res.ok || !res.body) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  return await readBodyAtMost(res.body, chunkBytes() + 1024 * 1024);
}

export async function stelenaHas(key: string): Promise<boolean> {
  if (!stelenaStoreConfigured()) return false;
  const until = brokenKeys.get(key);
  if (until !== undefined) {
    if (until > Date.now()) return false;
    brokenKeys.delete(key);
  }
  const keyBuf = storeKey();
  if (!keyBuf) return false;
  try {
    return (await lookupPart(keyId(key, keyBuf))) !== null;
  } catch (err) {
    console.warn(
      `[stelena-store] has ${key} failed:`,
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}

export async function stelenaGet(key: string): Promise<Response | null> {
  if (!stelenaStoreConfigured()) return null;
  const until = brokenKeys.get(key);
  if (until !== undefined) {
    if (until > Date.now()) return null;
    brokenKeys.delete(key);
  }
  const keyBuf = storeKey();
  if (!keyBuf) return null;

  try {
    const found = await lookupPart(keyId(key, keyBuf));
    if (!found) return null;

    const chunks: Buffer[] = [];
    for (const partId of found.parts) {
      const bytes = await fetchStoredPart(partId);
      if (!bytes) return null;
      chunks.push(bytes);
    }
    const ciphertext = Buffer.concat(chunks);
    if (ciphertext.length < OVERHEAD || !ciphertext.subarray(0, 4).equals(MAGIC)) {
      console.warn(`[stelena-store] stored ${key} has a bad header`);
      return null;
    }
    const iv = ciphertext.subarray(4, 4 + IV_BYTES);
    const tag = ciphertext.subarray(ciphertext.length - TAG_BYTES);
    const body = ciphertext.subarray(4 + IV_BYTES, ciphertext.length - TAG_BYTES);
    try {
      const decipher = createDecipheriv("aes-256-gcm", keyBuf, iv);
      decipher.setAuthTag(tag);
      const plain = Buffer.concat([decipher.update(body), decipher.final()]);
      return new Response(new Uint8Array(plain), {
        headers: {
          "content-type": found.contentType || "application/octet-stream",
          "content-length": String(plain.length),
        },
      });
    } catch (err) {
      brokenKeys.set(key, Date.now() + 10 * 60_000);
      console.warn(
        `[stelena-store] could not decrypt ${key}:`,
        err instanceof Error ? err.message : err,
      );
      return null;
    }
  } catch (err) {
    console.warn(
      `[stelena-store] get ${key} failed:`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}
