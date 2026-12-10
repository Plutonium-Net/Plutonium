import Fastify, { type FastifyInstance } from "fastify";
import fastifyWebsocket from "@fastify/websocket";
import { config, resolveCorsOrigin } from "./config.js";
import { PAGE } from "./page.js";
import accountsRoutes from "./accounts.js";
import catalogRoutes from "./catalog.js";
import { streamRoutes } from "./stream.js";
import { signalRoutes } from "./signal.js";

export async function buildServer(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: config.logLevel },
    trustProxy: true,
    bodyLimit: 256 * 1024,
  });

  app.addHook("onRequest", async (request, reply) => {
    const origin = resolveCorsOrigin(request.headers.origin);
    if (origin) reply.header("Access-Control-Allow-Origin", origin);
    reply.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    reply.header("Access-Control-Allow-Headers", "Content-Type, Accept");
    reply.header("Access-Control-Max-Age", "86400");
    reply.header("Vary", "Origin");
  });

  app.options("/*", async (_request, reply) => reply.code(204).send());

  await app.register(fastifyWebsocket, {
    options: { maxPayload: 1024 * 1024 },
  });

  app.get("/", async (_request, reply) =>
    reply
      .header("content-type", "text/html; charset=utf-8")
      .header("cache-control", "public, max-age=300")
      .send(PAGE),
  );

  // The page links /favicon.png. It is read from disk once and cached in
  // memory, so the route costs nothing after the first request.
  let favicon: Buffer | null = null;
  app.get("/favicon.png", async (_request, reply) => {
    favicon ??= Buffer.from(await Bun.file(new URL("./favicon.png", import.meta.url)).arrayBuffer());
    return reply
      .header("content-type", "image/png")
      .header("cache-control", "public, max-age=86400")
      .send(favicon);
  });

  app.get("/health", async () => {
    const now = new Date();
    const uptime = process.uptime();
    return {
      status: "ok",
      service: "cgapi",
      uptime: Math.round(uptime),
      uptime_s: uptime,
      time: now.toISOString(),
      timestamp: now.toISOString(),
    };
  });

  await app.register(accountsRoutes, { prefix: "/api" });
  await app.register(catalogRoutes, { prefix: "/api" });
  await app.register(streamRoutes, { prefix: "/api" });
  await app.register(signalRoutes, { prefix: "/api" });

  return app;
}

async function main(): Promise<void> {
  const app = await buildServer();
  let shuttingDown = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, "shutting down");

    const force = setTimeout(() => {
      app.log.warn("shutdown timed out, exiting");
      process.exit(1);
    }, 15_000);
    force.unref();

    try {
      await app.close();
      process.exit(0);
    } catch (error) {
      app.log.error({ err: error }, "shutdown failed");
      process.exit(1);
    }
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("unhandledRejection", (reason) => {
    app.log.error({ err: reason }, "unhandled rejection");
  });
  process.on("uncaughtException", (error) => {
    app.log.error({ err: error }, "uncaught exception");
    void shutdown("SIGTERM");
  });

  await app.listen({ port: config.port, host: config.host });
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
