import { FastifyInstance } from "fastify";
import { createReadStream, promises as fsp } from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import {
  CookieSourceError,
  clearYtCookies,
  cookieSummary,
  saveYtCookies,
  ytCookieArgs,
} from "../lib/ytCookies";
import {
  killProcessTree,
  resetYtmBlockState,
  resolveYtDlpPath,
  runYtDlpSlot,
  ytDlpRuntimeArgs,
  ytDlpSpawnEnv,
  ytmBase,
  ytmConfigured,
} from "../lib/ytm";
import { resetYtmSourceState } from "./music";

type RunResult = {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
};

type TestDownload = {
  dir: string;
  name: string;
  expires: number;
};

const TEST_FILE_TTL_MS = 10 * 60 * 1000;
const testDownloads = new Map<string, TestDownload>();

function cleanupTestDownloads(): void {
  const now = Date.now();
  for (const [token, entry] of testDownloads) {
    if (entry.expires > now) continue;
    testDownloads.delete(token);
    void fsp.rm(entry.dir, { recursive: true, force: true }).catch(() => {});
  }
}

function mimeForFile(name: string): string {
  const ext = path.extname(name).toLowerCase();
  if (ext === ".m4a" || ext === ".mp4") return "audio/mp4";
  if (ext === ".webm") return "audio/webm";
  if (ext === ".mp3") return "audio/mpeg";
  if (ext === ".opus") return "audio/ogg";
  return "application/octet-stream";
}

function runProcess(binary: string, args: string[], timeoutMs: number): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(binary, args, {
      env: ytDlpSpawnEnv(),
      detached: process.platform !== "win32",
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(child);
    }, timeoutMs);

    child.stdout?.on("data", (chunk) => {
      stdout = (stdout + String(chunk)).slice(-8000);
    });
    child.stderr?.on("data", (chunk) => {
      stderr = (stderr + String(chunk)).slice(-8000);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr: `${stderr}${err.message}`.trim(), timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

function cookieError(reply: { code: (status: number) => { send: (body: unknown) => unknown } }, status: number, message: string) {
  return reply.code(status).send({ error: message });
}

/** Video id, URL, or search query to hand to yt-dlp for the cookie test. */
function resolveTarget(input: string): string {
  const raw = input.trim();
  if (!raw) return "dQw4w9WgXcQ";
  if (/^https?:\/\//i.test(raw)) return raw;
  if (/^ytsearch/i.test(raw)) return raw;
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) {
    const base = ytmBase() || "https://music.youtube.com";
    return `${base}/watch?v=${raw}`;
  }
  return `ytsearch1:${raw}`;
}

export async function cookieTestRoutes(fastify: FastifyInstance) {
  fastify.get("/api/music/cookies", async (_req, reply) => {
    const summary = await cookieSummary();
    return reply.send({
      ...summary,
      ytmBase: ytmBase(),
      ytmConfigured: ytmConfigured(),
      ytdlp: await resolveYtDlpPath(),
      jsRuntimeArgs: ytDlpRuntimeArgs(),
      runtime: {
        bun: (process.versions as { bun?: string }).bun ?? null,
        execPath: process.execPath,
        platform: process.platform,
      },
    });
  });

  fastify.post("/api/music/cookies", async (req, reply) => {
    const body = (req.body ?? {}) as { source?: unknown };
    if (typeof body.source !== "string") return cookieError(reply, 400, "Paste a cookie source first.");
    try {
      const summary = await saveYtCookies(body.source);
      resetYtmSourceState();
      resetYtmBlockState();
      console.log(`[cookies] saved ${summary.count} cookies to ${summary.path}`);
      return reply.send(summary);
    } catch (err) {
      if (err instanceof CookieSourceError) return cookieError(reply, 400, err.message);
      throw err;
    }
  });

  fastify.delete("/api/music/cookies", async (_req, reply) => {
    await clearYtCookies();
    resetYtmSourceState();
    resetYtmBlockState();
    console.log("[cookies] cleared saved cookies");
    return reply.send(await cookieSummary());
  });

  fastify.get("/api/music/cookies/test/file/:token", async (req, reply) => {
    cleanupTestDownloads();
    const { token } = req.params as { token?: string };
    const entry = token ? testDownloads.get(token) : undefined;
    if (!entry || entry.expires <= Date.now()) {
      if (token) testDownloads.delete(token);
      return cookieError(reply, 404, "Test file not found or expired.");
    }
    const file = path.join(entry.dir, entry.name);
    try {
      await fsp.access(file);
    } catch {
      return cookieError(reply, 404, "Test file not found or expired.");
    }
    return reply
      .type(mimeForFile(entry.name))
      .header("content-disposition", `attachment; filename="${entry.name.replace(/"/g, "")}"`)
      .header("cache-control", "no-store")
      .send(createReadStream(file));
  });

  fastify.post("/api/music/cookies/test", async (req, reply) => {
    cleanupTestDownloads();
    const body = (req.body ?? {}) as {
      source?: unknown;
      target?: unknown;
      download?: unknown;
      client?: unknown;
      debug?: unknown;
    };

    if (typeof body.source === "string" && body.source.trim()) {
      try {
        const summary = await saveYtCookies(body.source);
        resetYtmSourceState();
        resetYtmBlockState();
        console.log(`[cookies] saved ${summary.count} cookies to ${summary.path}`);
      } catch (err) {
        if (err instanceof CookieSourceError) return cookieError(reply, 400, err.message);
        throw err;
      }
    }

    const binary = await resolveYtDlpPath();
    if (!binary) {
      return cookieError(reply, 503, "yt-dlp not found. Install it, or set YT_DLP_PATH to its location.");
    }

    const target = resolveTarget(typeof body.target === "string" ? body.target : "");
    const download = body.download === true;
    const client =
      typeof body.client === "string" && /^[a-z0-9_]+$/i.test(body.client.trim())
        ? body.client.trim()
        : "";
    const cookieArgs = ytCookieArgs();
    const debug = body.debug === true;
    const args = [...cookieArgs, ...ytDlpRuntimeArgs()];
    if (debug) args.push("--verbose");
    else args.push("--no-warnings");
    args.push("--no-playlist");
    if (client) args.push("--extractor-args", `youtube:player_client=${client}`);

    let workDir = "";
    if (download) {
      workDir = await fsp.mkdtemp(path.join(os.tmpdir(), "mapi-cookie-test-"));
      args.push(
        "--no-simulate",
        "-f",
        "bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best",
        "-o",
        path.join(workDir, "test.%(ext)s"),
      );
    } else {
      args.push("--simulate");
    }
    args.push("--print", "%(title)s\t%(uploader)s\t%(duration)s", target);

    const started = Date.now();
    const result = await runYtDlpSlot(() => runProcess(binary, args, download ? 90000 : 60000));
    const files: { name: string; bytes: number }[] = [];
    let downloadUrl = "";
    let downloadName = "";
    if (workDir) {
      try {
        for (const name of await fsp.readdir(workDir)) {
          const stat = await fsp.stat(path.join(workDir, name));
          if (stat.isFile()) files.push({ name, bytes: stat.size });
        }
      } catch {
        // The temp folder is gone; nothing to report.
      }

      const largest = files.reduce<(typeof files)[number] | null>(
        (top, file) => (!top || file.bytes > top.bytes ? file : top),
        null,
      );
      if (result.code === 0 && largest) {
        const token = crypto.randomBytes(18).toString("hex");
        testDownloads.set(token, {
          dir: workDir,
          name: largest.name,
          expires: Date.now() + TEST_FILE_TTL_MS,
        });
        const timer = setTimeout(cleanupTestDownloads, TEST_FILE_TTL_MS + 1000);
        timer.unref?.();
        downloadUrl = `/api/music/cookies/test/file/${token}`;
        downloadName = largest.name;
      } else {
        await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
      }
    }

    const summary = await cookieSummary();
    const ok = result.code === 0;
    console.log(
      `[cookie-test] ${ok ? "passed" : "failed"} in ${Date.now() - started}ms target=${target} cookies=${summary.count}`,
    );
    return reply.send({
      ok,
      code: result.code,
      timedOut: result.timedOut,
      durationMs: Date.now() - started,
      target,
      usedCookies: cookieArgs.length > 0,
      cookies: summary.count,
      cookiePath: summary.path,
      output: result.stdout.trim(),
      error: result.stderr.trim(),
      files,
      downloadUrl,
      downloadName,
    });
  });
}
