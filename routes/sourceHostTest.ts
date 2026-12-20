import { FastifyInstance } from "fastify";
import { readBodyAtMost } from "../lib/readBodyAtMost";

const PROBE_TIMEOUT_MS = 4000;
const PROBE_QUERY = "test";
const PROBE_LIMIT = 3;
const MAX_BODY_BYTES = 256 * 1024;
const SNIPPET_CHARS = 500;

type ProbeSample = { title: string; artist: string; duration?: number };

/** Accept a host with or without a scheme, and return its origin. Mirrors are
 * origins in MUSIC_API_BASES; callMusicApi builds /search/ from the origin. */
function normalizeHost(raw: unknown): string | null {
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
  return url.origin;
}

function sampleTracks(items: unknown[]): ProbeSample[] {
  const sample: ProbeSample[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const title = typeof row.title === "string" ? row.title : "";
    if (!title) continue;
    const artists = Array.isArray(row.artists) ? row.artists : [];
    const names = artists
      .map((artist) =>
        artist && typeof artist === "object" && typeof (artist as { name?: unknown }).name === "string"
          ? (artist as { name: string }).name
          : "",
      )
      .filter(Boolean);
    const artist = names.join(", ") || (typeof row.artist === "string" ? row.artist : "");
    const duration = typeof row.duration === "number" ? row.duration : undefined;
    sample.push({ title, artist, duration });
    if (sample.length >= PROBE_LIMIT) break;
  }
  return sample;
}

export async function sourceHostTestRoutes(fastify: FastifyInstance) {
  fastify.post("/api/music/source-host/test", async (req, reply) => {
    const body = (req.body ?? {}) as { url?: unknown; host?: unknown };
    const base = normalizeHost(body.url ?? body.host);
    if (!base) {
      return reply
        .code(400)
        .send({ error: "Enter a valid http(s) host, for example https://hifi.example.com." });
    }

    const probeUrl = new URL("/search/", base);
    probeUrl.searchParams.set("s", PROBE_QUERY);
    probeUrl.searchParams.set("limit", String(PROBE_LIMIT));
    const started = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);

    let status: number | null = null;
    let contentType = "";
    let text = "";
    let failure = "";
    try {
      const res = await fetch(probeUrl, {
        signal: ctrl.signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          Accept: "application/json, */*",
          "Accept-Language": "en-US,en;q=0.9",
          Origin: "https://listen.tidal.com",
          Referer: "https://listen.tidal.com/",
        },
      });
      status = res.status;
      contentType = res.headers.get("content-type") || "";
      const limit = res.ok ? MAX_BODY_BYTES : 16 * 1024;
      const raw = res.body ? await readBodyAtMost(res.body, limit) : Buffer.alloc(0);
      if (raw === null) {
        failure = `Response is larger than ${Math.round(limit / 1024)} KB.`;
      } else {
        text = raw.toString("utf8");
        if (!res.ok) failure = `HTTP ${res.status}`;
      }
    } catch (err) {
      failure = ctrl.signal.aborted
        ? `Timed out after ${PROBE_TIMEOUT_MS} ms.`
        : `Request failed: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      clearTimeout(timer);
    }

    const durationMs = Date.now() - started;
    const snippet = text.slice(0, SNIPPET_CHARS);
    const fail = (error: string) =>
      reply.send({
        ok: false,
        base,
        requestUrl: probeUrl.toString(),
        status,
        durationMs,
        contentType,
        itemCount: 0,
        sample: [] as ProbeSample[],
        error,
        snippet,
      });

    if (failure) return fail(failure);

    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return fail(`Response is not JSON${contentType ? ` (${contentType})` : ""}.`);
    }

    const items = (data as { data?: { items?: unknown } } | null)?.data?.items;
    if (!Array.isArray(items)) {
      const keys =
        data && typeof data === "object" ? Object.keys(data).slice(0, 12).join(", ") : typeof data;
      return fail(`JSON has no data.items list (top-level: ${keys || "empty"}).`);
    }

    return reply.send({
      ok: true,
      base,
      requestUrl: probeUrl.toString(),
      status,
      durationMs,
      contentType,
      itemCount: items.length,
      sample: sampleTracks(items),
      error: "",
      snippet: "",
    });
  });
}
