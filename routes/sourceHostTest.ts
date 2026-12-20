import { FastifyInstance } from "fastify";
import { readBodyAtMost } from "../lib/readBodyAtMost";

const PROBE_TIMEOUT_MS = 60000;
const RICKROLL_ID = "dQw4w9WgXcQ";
const RANGE_BYTES = 64 * 1024;
const ERROR_BODY_BYTES = 16 * 1024;
const SNIPPET_CHARS = 500;

/** Treat the pasted URL as the MAPI base (or a proxy base such as
 * https://api.plutoniumnet.work/music), and return both that base and its
 * /api/music prefix. A URL that already ends in /api/music is accepted too. */
function normalizeBase(raw: unknown): { base: string; apiBase: string } | null {
  if (typeof raw !== "string") return null;
  let text = raw.trim();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (!url.hostname || /\s/.test(url.hostname)) return null;

  const cleaned = `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  if (/\/api\/music$/i.test(cleaned)) {
    const base = cleaned.replace(/\/api\/music$/i, "") || url.origin;
    return { base, apiBase: cleaned };
  }
  return { base: cleaned, apiBase: `${cleaned}/api/music` };
}

/** Read only the first bytes of a stream, then cancel the rest. */
async function readFirstBytes(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<number> {
  if (!body) return 0;
  const reader = body.getReader();
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) total += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return total;
}

export async function sourceHostTestRoutes(fastify: FastifyInstance) {
  fastify.post("/api/music/source-host/test", async (req, reply) => {
    const body = (req.body ?? {}) as { url?: unknown; host?: unknown };
    const normalized = normalizeBase(body.url ?? body.host);
    if (!normalized) {
      return reply
        .code(400)
        .send({ error: "Enter a valid http(s) base URL, for example https://api.plutoniumnet.work/music." });
    }
    const { base, apiBase } = normalized;

    const streamUrl = new URL(`${apiBase}/stream`);
    streamUrl.searchParams.set("id", RICKROLL_ID);
    streamUrl.searchParams.set("source", "ytm");

    const started = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);

    let status: number | null = null;
    let contentType = "";
    let contentRange = "";
    let bytes = 0;
    let snippet = "";
    let failure = "";
    try {
      const res = await fetch(streamUrl, {
        signal: ctrl.signal,
        headers: {
          Range: `bytes=0-${RANGE_BYTES - 1}`,
          Accept: "*/*",
        },
      });
      status = res.status;
      contentType = res.headers.get("content-type") || "";
      if (!res.ok) {
        const raw = res.body ? await readBodyAtMost(res.body, ERROR_BODY_BYTES) : null;
        snippet = raw ? raw.toString("utf8").slice(0, SNIPPET_CHARS) : "";
        failure = `HTTP ${res.status}`;
      } else {
        contentRange = res.headers.get("content-range") || "";
        bytes = await readFirstBytes(res.body, RANGE_BYTES);
        if (bytes === 0) {
          failure = "The server returned an empty audio body.";
        } else if (!/^audio\//i.test(contentType) && !/octet-stream/i.test(contentType)) {
          failure = `The server returned ${contentType || "an unknown content type"} instead of audio.`;
        }
      }
    } catch (err) {
      failure = ctrl.signal.aborted
        ? `Timed out after ${PROBE_TIMEOUT_MS} ms.`
        : `Request failed: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      clearTimeout(timer);
    }

    const durationMs = Date.now() - started;
    const ok = !failure;
    return reply.send({
      ok,
      base,
      apiBase,
      streamUrl: streamUrl.toString(),
      status,
      durationMs,
      contentType,
      contentRange,
      bytes,
      error: failure,
      snippet,
    });
  });
}
