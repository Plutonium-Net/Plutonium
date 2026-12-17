"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_FILE_BYTES = void 0;
exports.handlePchatFileUpload = handlePchatFileUpload;
exports.handlePchatFileDownload = handlePchatFileDownload;
const crypto = require("node:crypto");
const config_1 = require("./config");
const verify_1 = require("./verify");

// pChat encrypts files in the browser before upload. The extra 1 KiB covers
// the AES-GCM tag and any future envelope overhead while still keeping the
// stored attachment well below Discord's upload limit.
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_BODY_BYTES = MAX_FILE_BYTES + 1024;
exports.MAX_FILE_BYTES = MAX_FILE_BYTES;

function sendJson(res, status, body) {
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
    });
    res.end(`${JSON.stringify(body)}\n`);
}

function bearerToken(req) {
    const header = req.headers.authorization;
    const value = Array.isArray(header) ? header[0] : header;
    if (typeof value !== "string")
        return null;
    const match = /^Bearer\s+(.+)$/i.exec(value.trim());
    return match ? match[1].trim() : null;
}

async function authenticate(req) {
    const token = bearerToken(req);
    if (!token) {
        return { ok: false, status: 401, error: "unauthorized", message: "Sign in to use pChat files." };
    }
    const identity = await (0, verify_1.verifyFirebaseToken)(token);
    if (!identity.verified) {
        return { ok: false, status: 401, error: "unauthorized", message: "Sign in again to use pChat files." };
    }
    return { ok: true, uid: identity.uid };
}

function filesConfig() {
    const guildId = config_1.config.pchatFilesGuildId;
    const channelId = config_1.config.pchatFilesChannelId;
    if (!guildId || !channelId)
        return null;
    return { guildId, channelId };
}

function readBuffer(req, maxBytes) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        let done = false;
        req.on("data", (chunk) => {
            if (done)
                return;
            size += chunk.length;
            if (size > maxBytes) {
                done = true;
                reject(Object.assign(new Error("too_large"), { code: "too_large" }));
                return;
            }
            chunks.push(chunk);
        });
        req.on("end", () => {
            if (done)
                return;
            done = true;
            resolve(Buffer.concat(chunks));
        });
        req.on("error", (err) => {
            if (done)
                return;
            done = true;
            reject(err);
        });
    });
}

async function resolveFilesChannel(client, cfg) {
    if (!client || typeof client.isReady !== "function" || !client.isReady()) {
        return { ok: false, error: "bot_not_ready" };
    }
    let guild = client.guilds?.cache?.get(cfg.guildId);
    if (!guild && typeof client.guilds?.fetch === "function") {
        try {
            guild = await client.guilds.fetch(cfg.guildId);
        }
        catch (err) {
            console.error(`[pchat-files] Could not fetch guild ${cfg.guildId}:`, err?.message ?? err);
            return { ok: false, error: "guild_unavailable" };
        }
    }
    if (!guild)
        return { ok: false, error: "guild_unavailable" };

    let channel = guild.channels?.cache?.get(cfg.channelId);
    if (!channel && typeof guild.channels?.fetch === "function") {
        try {
            channel = await guild.channels.fetch(cfg.channelId);
        }
        catch (err) {
            console.error(`[pchat-files] Could not fetch channel ${cfg.channelId}:`, err?.message ?? err);
            return { ok: false, error: "channel_unavailable" };
        }
    }
    if (!channel)
        return { ok: false, error: "channel_unavailable" };
    return { ok: true, channel };
}

function configError(res) {
    sendJson(res, 503, {
        ok: false,
        error: "not_configured",
        message: "pChat file storage is not configured on the bot yet.",
    });
}

function channelError(res, error) {
    const message = error === "bot_not_ready"
        ? "Stelena is still starting. Try again in a moment."
        : "The pChat file channel is unavailable right now.";
    sendJson(res, 503, { ok: false, error, message });
}

async function handlePchatFileUpload(req, res, client) {
    const auth = await authenticate(req);
    if (!auth.ok) {
        sendJson(res, auth.status, { ok: false, error: auth.error, message: auth.message });
        return;
    }
    const cfg = filesConfig();
    if (!cfg) {
        configError(res);
        return;
    }

    let bytes;
    try {
        bytes = await readBuffer(req, MAX_BODY_BYTES);
    }
    catch (err) {
        if (err?.code === "too_large") {
            sendJson(res, 413, {
                ok: false,
                error: "too_large",
                message: "Files can be up to 10 MB.",
            });
            return;
        }
        sendJson(res, 400, { ok: false, error: "read_failed", message: "Could not read the file." });
        return;
    }
    if (!bytes.length) {
        sendJson(res, 400, { ok: false, error: "empty", message: "The file is empty." });
        return;
    }

    const resolved = await resolveFilesChannel(client, cfg);
    if (!resolved.ok) {
        channelError(res, resolved.error);
        return;
    }
    const channel = resolved.channel;
    if (typeof channel.send !== "function") {
        channelError(res, "channel_not_sendable");
        return;
    }

    // The browser already encrypted the bytes. The name is random so Discord
    // does not learn the original file name; that stays in the pChat message.
    const name = `pchat-${Date.now().toString(36)}-${crypto.randomBytes(6).toString("hex")}.bin`;
    try {
        const message = await channel.send({
            files: [{ attachment: bytes, name }],
            allowedMentions: { parse: [] },
        });
        const attachment = message?.attachments?.first?.();
        if (!attachment) {
            sendJson(res, 502, {
                ok: false,
                error: "delivery_failed",
                message: "Discord did not return the stored file.",
            });
            return;
        }
        console.log(`[pchat-files] Stored ${bytes.length} bytes for account ${auth.uid} as message ${message.id}`);
        sendJson(res, 200, { ok: true, id: message.id, size: bytes.length });
    }
    catch (err) {
        console.error("[pchat-files] Upload failed:", err);
        const status = err?.code === 40005 || err?.status === 413 || /too large|size/i.test(String(err?.message ?? ""))
            ? 413
            : 502;
        sendJson(res, status, {
            ok: false,
            error: status === 413 ? "too_large" : "delivery_failed",
            message: status === 413
                ? "Files can be up to 10 MB."
                : "Stelena could not store that file right now. Try again shortly.",
        });
    }
}

async function handlePchatFileDownload(req, res, client, fileId) {
    const auth = await authenticate(req);
    if (!auth.ok) {
        sendJson(res, auth.status, { ok: false, error: auth.error, message: auth.message });
        return;
    }
    const cfg = filesConfig();
    if (!cfg) {
        configError(res);
        return;
    }
    if (!/^\d{17,20}$/.test(fileId)) {
        sendJson(res, 404, { ok: false, error: "not_found", message: "That file does not exist." });
        return;
    }

    const resolved = await resolveFilesChannel(client, cfg);
    if (!resolved.ok) {
        channelError(res, resolved.error);
        return;
    }
    const channel = resolved.channel;
    if (!channel.messages || typeof channel.messages.fetch !== "function") {
        channelError(res, "channel_not_readable");
        return;
    }

    let message;
    try {
        message = await channel.messages.fetch(fileId);
    }
    catch (err) {
        if (err?.code === 10008) {
            sendJson(res, 404, { ok: false, error: "not_found", message: "That file does not exist." });
            return;
        }
        console.error(`[pchat-files] Could not fetch message ${fileId}:`, err?.message ?? err);
        sendJson(res, 502, { ok: false, error: "delivery_failed", message: "Could not load that file." });
        return;
    }

    const attachment = message?.attachments?.first?.();
    if (!attachment?.url) {
        sendJson(res, 404, { ok: false, error: "not_found", message: "That file does not exist." });
        return;
    }

    try {
        const upstream = await fetch(attachment.url, { cache: "no-store" });
        if (!upstream.ok) {
            sendJson(res, 502, { ok: false, error: "delivery_failed", message: "Could not load that file." });
            return;
        }
        const bytes = Buffer.from(await upstream.arrayBuffer());
        res.writeHead(200, {
            "Content-Type": "application/octet-stream",
            "Content-Length": String(bytes.length),
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": 'attachment; filename="pchat-file.bin"',
        });
        res.end(bytes);
    }
    catch (err) {
        console.error(`[pchat-files] Download failed for ${fileId}:`, err?.message ?? err);
        sendJson(res, 502, { ok: false, error: "delivery_failed", message: "Could not load that file." });
    }
}
