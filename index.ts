import { readFileSync } from "node:fs";
import Fastify from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import { musicRoutes, musicStats } from "./routes/music";
import { cookieTestRoutes } from "./routes/cookieTest";
import { sourceHostTestRoutes } from "./routes/sourceHostTest";
import { startCacheSweep } from "./lib/cacheSweep";
import { artCacheDir, artCacheStats } from "./lib/artCache";
import { r2 } from "./lib/r2";
import { ytmBase, ytmCacheDir, ytmConfigured, ytmStats } from "./lib/ytm";
import { musicPage } from "./lib/page";
import { cookieTestPage } from "./lib/cookiePage";
import { sourceHostTestPage } from "./lib/sourcePage";
import { loadYtCookiesFromEnv } from "./lib/ytCookies";

const fastify = Fastify({ logger: { level: "info" } });
const icon = readFileSync(new URL("./favicon.png", import.meta.url));

async function startServer() {
  await fastify.register(cors, { origin: true });
  // Off unless a route asks for it (the artwork proxy does).
  await fastify.register(rateLimit, { global: false });
  fastify.register(musicRoutes);
  fastify.register(cookieTestRoutes);
  fastify.register(sourceHostTestRoutes);

  // The page a browser gets at the root. The readings it shows come from
  // /health below.
  fastify.get("/", async (_req, reply) => {
    reply.type("text/html; charset=utf-8").header("cache-control", "public, max-age=300");
    return musicPage;
  });

  // Quick cookie test page: paste a cookie source, save it, test yt-dlp.
  fastify.get("/test", async (_req, reply) => {
    reply.type("text/html; charset=utf-8").header("cache-control", "no-store");
    return cookieTestPage;
  });

  // Source host test page: paste a music API mirror host and test it.
  fastify.get("/test/source", async (_req, reply) => {
    reply.type("text/html; charset=utf-8").header("cache-control", "no-store");
    return sourceHostTestPage;
  });

  // Health check for monitors and for the page: a yes/no plus enough state to
  // tell what the server is running without.
  fastify.get("/health", async () => {
    const mem = process.memoryUsage();
    return {
      status: "ok",
      service: "music",
      time: new Date().toISOString(),
      uptime_s: Math.round(process.uptime()),
      message: "MAPI is up",
      memory_mb: {
        rss: Math.round(mem.rss / 1048576),
        heapUsed: Math.round(mem.heapUsed / 1048576),
      },
      configured: { ytm: ytmConfigured(), ytmBase: ytmBase() ?? null, r2: r2 !== null },
      streams: musicStats(),
      caches: { art: artCacheStats(), ytm: ytmStats() },
    };
  });

  // The page links /favicon.png, which is the white Plutonium icon.
  fastify.get("/favicon.png", async (_req, reply) => {
    reply.type("image/png").header("cache-control", "public, max-age=86400");
    return icon;
  });

  fastify.setNotFoundHandler((req, res) => {
    res
      .code(404)
      .send({
        error: `${req.url} was not found on this server. Check the spelling and try again.`,
      });
  });

  const envCookies = await loadYtCookiesFromEnv();
  if (envCookies.loaded) {
    console.log(`Cookies: loaded ${envCookies.count} from YTM_COOKIES_B64 into ${envCookies.path}`);
  }

  try {
    // PORT first, so a host that assigns one needs no extra config.
    const usePort = Number(process.env.PORT) || Number(process.env.MUSIC_PORT) || 2010;
    await fastify.listen({ port: usePort, host: "0.0.0.0" });

    const gb = (v: string | undefined, dflt: number) => (Number(v) || dflt) * 1024 ** 3;
    const day = 24 * 60 * 60 * 1000;
    // With R2 behind it (lib/r2.ts) the disk only needs the covers people keep
    // opening. Without it, an evicted cover goes back to a provider that
    // rate-limits us, so the disk stays big.
    startCacheSweep("art", artCacheDir(), { maxBytes: gb(process.env.ART_CACHE_MAX_GB, r2 ? 5 : 20), maxAgeMs: 60 * day });
    startCacheSweep("ytm", ytmCacheDir(), { maxBytes: gb(process.env.YTM_CACHE_MAX_GB, 8), maxAgeMs: 30 * day });

    const base = ytmBase();
    if (base) console.log(`YouTube Music: ${base}`);
    else console.warn("YouTube Music: not configured. Search works, nothing will play until YTM_BASE is set (see .env.example)");
    if (r2) console.log(`R2: ${process.env.R2_BASE} (bucket ${process.env.R2_BUCKET})`);
    else console.warn("R2: not configured. Audio and artwork are kept on local disk only (see .env.example)");
    console.log("MAPI spinning safely on http://localhost:" + usePort);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}

startServer();
