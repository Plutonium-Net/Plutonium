"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.startHealthServer = startHealthServer;
const http = __importStar(require("node:http"));
const rotation_1 = require("./lib/rotation");
const presence_1 = require("./lib/presence");
const feedback_1 = require("./lib/feedback");
const feedback_types_1 = require("./lib/feedback-types");
const pchat_files_1 = require("./lib/pchat-files");
const status_1 = require("./lib/status");
const verification_api_1 = require("./lib/verification-api");
const partners_1 = require("./lib/partners");
const ws_1 = require("ws");
const { apiKeyMatches, providedKey } = require("./lib/api-auth");
const page_1 = require("./page");
const fs = require("node:fs");
const path = require("node:path");
const port = Number(process.env.PORT ?? 3000);

// The white Plutonium icon, served at /favicon.png. It sits in the project
// root, so the same relative path works from src and from dist.
let faviconPng = null;
try {
    faviconPng = fs.readFileSync(path.join(__dirname, "..", "favicon.png"));
}
catch (err) {
    console.warn("[health] favicon.png not found, /favicon.png will answer 404");
}
const STATUS_WS_PATH = "/status/ws";
const STATUS_WS_TICK_MS = 1000;
const STATUS_STARTING = "The first check pass has not finished yet.";
// The status stream sends the whole snapshot under type "snapshot" whenever a
// check pass lands, and a light type "tick" every second so the countdown to
// the next refresh counts down live without the client reconnecting.
function statusFrame(type, snapshot) {
    if (!snapshot)
        return JSON.stringify({ type: "starting", message: STATUS_STARTING, sentAt: new Date().toISOString() });
    return JSON.stringify({ type, data: snapshot, sentAt: new Date().toISOString() });
}
function applyCors(req, res) {
    const origin = req.headers.origin;
    if (origin) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", req.headers["access-control-request-headers"] ?? "*");
        res.setHeader("Access-Control-Max-Age", "86400");
        res.setHeader("Vary", "Origin");
    }
}
const STATUS_API_ROUTE = "/api/status";

// Read-only snapshot for Ari: the same checks the public /status page shows,
// plus the bot's own figures. It never triggers a check pass, so it is cheap.
function statusApiPayload(client) {
    const snapshot = (0, status_1.statusSnapshot)();
    const presence = (0, presence_1.onlineSnapshot)(client);
    const lastChange = (0, rotation_1.rotationStatus)();
    const isReady = client.isReady();
    return {
        ok: true,
        source: "stelenaondiscord",
        generatedAt: new Date().toISOString(),
        bot: {
            tag: client.user?.tag ?? null,
            ready: isReady,
            uptimeSeconds: Math.floor(process.uptime()),
            guilds: isReady ? client.guilds.cache.size : null,
            latencyMs: isReady ? Math.round(client.ws.ping) : null,
        },
        online: presence ?? null,
        lastIconChange: lastChange ?? null,
        checks: snapshot
            ? {
                level: snapshot.level,
                label: snapshot.label,
                note: snapshot.note,
                totals: snapshot.totals,
                updatedAt: snapshot.updatedAt,
                secondsUntilNextCheck: snapshot.secondsUntilNextCheck ?? null,
                simulated: snapshot.simulation ? snapshot.simulation.label : null,
                targets: (snapshot.targets ?? []).map((target) => ({
                    name: target.name,
                    group: target.group ?? null,
                    status: target.status,
                    responseMs: typeof target.responseMs === "number" ? target.responseMs : null,
                    error: target.error ?? null,
                })),
            }
            : null,
    };
}

function startHealthServer(client) {
    const server = http.createServer((req, res) => {
        applyCors(req, res);
        if (req.method === "OPTIONS") {
            res.writeHead(204);
            res.end();
            return;
        }
        const url = new URL(req.url ?? "/", "http://localhost");
        if (req.method === "GET" && url.pathname === "/online") {
            const snapshot = (0, presence_1.onlineSnapshot)(client);
            const asText = url.searchParams.get("format") === "text";
            res.writeHead(200, {
                "Content-Type": asText ? "text/plain; charset=utf-8" : "application/json",
                "Cache-Control": "no-store",
            });
            res.end(asText ? `${snapshot.online}\n` : `${JSON.stringify(snapshot, null, 2)}\n`);
            return;
        }
        if (req.method === "GET" && url.pathname === "/status") {
            const snapshot = (0, status_1.statusSnapshot)();
            if (client.isReady())
                (0, status_1.checkStatusOnDemand)(client);
            if (!snapshot) {
                res.writeHead(503, { "Content-Type": "application/json", "Cache-Control": "no-store" });
                res.end(`${JSON.stringify({ status: "starting", message: STATUS_STARTING })}\n`);
                return;
            }
            const asText = url.searchParams.get("format") === "text";
            res.writeHead(200, {
                "Content-Type": asText ? "text/plain; charset=utf-8" : "application/json",
                "Cache-Control": "no-store",
            });
            if (!asText) {
                res.end(`${JSON.stringify(snapshot, null, 2)}\n`);
                return;
            }
            const lines = snapshot.targets.map((target) => {
                const detail = target.status === "down" ? (target.error ?? "unreachable") : `${target.responseMs}ms`;
                return `${target.status === "up" ? "up  " : target.status === "slow" ? "slow" : "down"}  ${target.name.padEnd(28)} ${detail}`;
            });
            const simulation = snapshot.simulation;
            const heading = simulation
                ? `🧪 SIMULATED ${simulation.label} (${simulation.secondsLeft}s left)\n`
                : `${snapshot.emoji} ${snapshot.label}  (${snapshot.totals.up} up, ${snapshot.totals.slow} slow, ${snapshot.totals.down} down)\n`;
            const nextIn = snapshot.secondsUntilNextCheck;
            const nextLine = typeof nextIn === "number" ? `next check in ${nextIn}s\n` : "next check pending\n";
            res.end(`${heading}${nextLine}${lines.join("\n")}\n`);
            return;
        }
        if (req.method === "GET" && (url.pathname === "/partners" || url.pathname === "/partners/")) {
            (0, partners_1.getPartners)(client)
                .then((result) => {
                if (!result.ok) {
                    const status = result.error === "not_configured" || result.error === "starting" ? 503 : 502;
                    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
                    res.end(JSON.stringify({
                        ok: false,
                        error: result.error,
                        message: result.error === "not_configured"
                            ? "Partners are not wired up on the bot yet; set PARTNERS_FORUM_CHANNEL_ID."
                            : result.error === "not_forum"
                                ? "That channel is not a forum channel."
                                : "Could not read the partner forum just now.",
                    }) + "\n");
                    return;
                }
                res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=60" });
                res.end(`${JSON.stringify(result)}\n`);
            })
                .catch((err) => {
                console.error("[partners] Unhandled error building the partner list:", err);
                if (!res.headersSent) {
                    res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
                    res.end(JSON.stringify({ ok: false, error: "internal", message: "Internal error reading the partner forum." }) + "\n");
                    return;
                }
                res.end();
            });
            return;
        }
        if (req.method === "GET" && url.pathname === "/feedback/types") {
            res.writeHead(200, {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "public, max-age=300",
            });
            res.end(`${JSON.stringify({ types: (0, feedback_types_1.listTypes)() }, null, 2)}\n`);
            return;
        }
        if (req.method === "POST" && (url.pathname === "/feedback" || url.pathname === "/feedback/")) {
            (0, feedback_1.handleFeedbackRequest)(req, res, client).catch((err) => {
                console.error("[feedback] Unhandled error handling a submission:", err);
                if (!res.headersSent) {
                    res.writeHead(500, { "Content-Type": "application/json" });
                    res.end(JSON.stringify({ ok: false, error: "internal", message: "Internal error filing that report." }));
                    return;
                }
                res.end();
            });
            return;
        }
        if (req.method === "POST" && (url.pathname === "/pchat/files" || url.pathname === "/pchat/files/")) {
            (0, pchat_files_1.handlePchatFileUpload)(req, res, client).catch((err) => {
                console.error("[pchat-files] Unhandled error storing a file:", err);
                if (!res.headersSent) {
                    res.writeHead(500, { "Content-Type": "application/json" });
                    res.end(JSON.stringify({ ok: false, error: "internal", message: "Internal error storing that file." }));
                    return;
                }
                res.end();
            });
            return;
        }
        if (req.method === "GET" && (url.pathname === "/pchat/files/lookup" || url.pathname === "/pchat/files/lookup/")) {
            const key = url.searchParams.get("key") ?? "";
            (0, pchat_files_1.handlePchatFileLookup)(req, res, client, key).catch((err) => {
                console.error("[pchat-files] Unhandled error looking up a cache file:", err);
                if (!res.headersSent) {
                    res.writeHead(500, { "Content-Type": "application/json" });
                    res.end(JSON.stringify({ ok: false, error: "internal", message: "Internal error looking up that file." }));
                    return;
                }
                res.end();
            });
            return;
        }
        if (req.method === "GET" && /^\/pchat\/files\/[^/]+\/?$/.test(url.pathname)) {
            const fileId = url.pathname.replace(/^\/pchat\/files\//, "").replace(/\/$/, "");
            (0, pchat_files_1.handlePchatFileDownload)(req, res, client, fileId).catch((err) => {
                console.error("[pchat-files] Unhandled error loading a file:", err);
                if (!res.headersSent) {
                    res.writeHead(500, { "Content-Type": "application/json" });
                    res.end(JSON.stringify({ ok: false, error: "internal", message: "Internal error loading that file." }));
                    return;
                }
                res.end();
            });
            return;
        }
        if (req.method === "POST" && (url.pathname === "/verify/complete" || url.pathname === "/verify/complete/")) {
            (0, verification_api_1.handleVerifyCompleteRequest)(req, res, client).catch((err) => {
                console.error("[verify] Unhandled error completing a verification:", err);
                if (!res.headersSent) {
                    res.writeHead(500, { "Content-Type": "application/json" });
                    res.end(JSON.stringify({ ok: false, error: "internal", message: "Internal error completing that verification." }));
                    return;
                }
                res.end();
            });
            return;
        }
        if (req.method === "GET" && url.pathname === "/") {
            res.writeHead(200, {
                "Content-Type": "text/html; charset=utf-8",
                "Cache-Control": "public, max-age=300",
            });
            res.end((0, page_1.renderPage)());
            return;
        }
        if (req.method === "GET" && url.pathname === "/favicon.png") {
            if (!faviconPng) {
                res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
                res.end("Not found\n");
                return;
            }
            res.writeHead(200, {
                "Content-Type": "image/png",
                "Cache-Control": "public, max-age=86400",
            });
            res.end(faviconPng);
            return;
        }
        if (req.method === "GET" && url.pathname === "/health") {
            const isReady = client.isReady();
            if (isReady)
                (0, rotation_1.checkRotationOnDemand)(client);
            if (isReady)
                (0, status_1.checkStatusOnDemand)(client);
            res.writeHead(200, {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "no-store",
            });
            res.end(JSON.stringify({
                status: isReady ? "ok" : "starting",
                service: "stelena",
                time: new Date().toISOString(),
                uptime_s: Math.floor(process.uptime()),
            }) + "\n");
            return;
        }
        if (req.method === "GET" && url.pathname === "/healthz") {
            const isReady = client.isReady();
            if (isReady)
                (0, rotation_1.checkRotationOnDemand)(client);
            if (isReady)
                (0, status_1.checkStatusOnDemand)(client);
            const lastChange = (0, rotation_1.rotationStatus)();
            res.writeHead(isReady ? 200 : 503, { "Content-Type": "application/json" });
            res.end(JSON.stringify({
                status: isReady ? "ok" : "starting",
                bot: client.user?.tag ?? null,
                uptimeSeconds: Math.floor(process.uptime()),
                lastIconChange: lastChange ?? null,
            }));
            return;
        }
        if (req.method === "GET" && url.pathname.replace(/\/+$/, "") === STATUS_API_ROUTE) {
            const expectedKey = process.env.STATUS_API_KEY ?? "";
            if (!expectedKey) {
                res.writeHead(503, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
                res.end(JSON.stringify({ ok: false, error: "not_configured", message: "STATUS_API_KEY is not set on this service." }) + "\n");
                return;
            }
            if (!apiKeyMatches(expectedKey, providedKey(req.headers, url))) {
                res.writeHead(401, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
                res.end(JSON.stringify({ ok: false, error: "unauthorized" }) + "\n");
                return;
            }
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
            res.end(JSON.stringify(statusApiPayload(client), null, 2) + "\n");
            return;
        }
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "not_found" }));
    });
    const sockets = new Set();
    const wss = new ws_1.WebSocketServer({ noServer: true });
    wss.on("connection", (socket) => {
        sockets.add(socket);
        socket.on("close", () => sockets.delete(socket));
        socket.on("error", () => sockets.delete(socket));
        socket.send(statusFrame("snapshot", (0, status_1.statusSnapshot)()));
    });
    server.on("upgrade", (req, socket, head) => {
        const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
        if (pathname !== STATUS_WS_PATH) {
            socket.destroy();
            return;
        }
        wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
    });
    let lastUpdatedAt = null;
    const statusTicker = setInterval(() => {
        if (sockets.size === 0)
            return;
        const snapshot = (0, status_1.statusSnapshot)();
        const updatedAt = snapshot ? snapshot.updatedAt : null;
        const type = updatedAt && updatedAt !== lastUpdatedAt ? "snapshot" : "tick";
        if (updatedAt)
            lastUpdatedAt = updatedAt;
        const text = statusFrame(type, snapshot);
        for (const socket of sockets) {
            if (socket.readyState === ws_1.WebSocket.OPEN)
                socket.send(text);
        }
    }, STATUS_WS_TICK_MS);
    if (typeof statusTicker.unref === "function")
        statusTicker.unref();
    server.listen(port, () => {
        console.log(`[health] Listening on port ${port} (live status stream: ws://host${STATUS_WS_PATH})`);
    });
    const shutdown = (signal) => {
        console.log(`[health] ${signal} received, shutting down`);
        clearInterval(statusTicker);
        wss.close();
        server.close(() => {
            client
                .destroy()
                .catch((err) => console.error("[health] Error destroying client", err))
                .finally(() => process.exit(0));
        });
    };
    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
}
