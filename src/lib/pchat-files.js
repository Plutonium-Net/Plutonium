"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_FILE_BYTES = void 0;
exports.handlePchatFileUpload = handlePchatFileUpload;
exports.handlePchatFileDownload = handlePchatFileDownload;
exports.handlePchatFileLookup = handlePchatFileLookup;
const crypto = require("node:crypto");
const config_1 = require("./config");
const verify_1 = require("./verify");
const { apiKeyMatches, providedKey } = require("./api-auth");

// pChat encrypts files in the browser before upload. The extra 1 KiB covers
// the AES-GCM tag and any future envelope overhead while still keeping the
// stored attachment well below Discord's upload limit.
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_BODY_BYTES = MAX_FILE_BYTES + 1024;
exports.MAX_FILE_BYTES = MAX_FILE_BYTES;

const CACHE_PREFIX = "mapi_";
const CACHE_FILE_RE = /^mapi_([A-Za-z0-9_-]{1,64})_([a-f0-9]{8,32})_(\d+)of(\d+)_([A-Za-z0-9_-]+)\.bin$/;
const CACHE_KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TYPE_RE = /^[A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+$/;
const UPLOAD_ID_RE = /^[a-f0-9]{8,32}$/;
const PAGE_SIZE = 100;
const SCAN_PAGES = 100;
const FULL_SCAN_MISS_MS = 5 * 60_000;
const MESSAGE_FETCH_TIMEOUT_MS = 10_000;
const UPSTREAM_TIMEOUT_MS = 20_000;

// Rejects a Discord call that does not answer in time, so the request returns a
// JSON error before the proxy gives up with an HTML 502.
function withTimeout(promise, ms, label) {
    let timer;
    const timeout = new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
            reject(Object.assign(new Error(`${label} timed out after ${ms} ms`), { code: "timeout" }));
        }, ms);
        if (typeof timer.unref === "function") timer.unref();
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// In-memory shortcut: cache key -> one complete set of message ids. The channel
// is the source of truth; a miss reads recent history and rebuilds this.
const cacheIndex = new Map();
const partialUploads = new Map();
let lastFullScanAt = 0;

function sendJson(res, status, body) {
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
    });
    res.end(`${JSON.stringify(body)}\n`);
}

function requestUrl(req) {
    return new URL(req.url ?? "/", "http://localhost");
}

function bearerToken(req) {
    const header = req.headers.authorization;
    const value = Array.isArray(header) ? header[0] : header;
    if (typeof value !== "string")
        return null;
    const match = /^Bearer\s+(.+)$/i.exec(value.trim());
    return match ? match[1].trim() : null;
}

function serviceAuthorized(req) {
    const expected = config_1.config.pchatFilesApiKey;
    if (!expected) return false;
    const provided = providedKey(req.headers, requestUrl(req));
    return !!(provided && apiKeyMatches(expected, provided));
}

async function authenticate(req) {
    if (serviceAuthorized(req)) {
        return { ok: true, uid: "service" };
    }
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

function uploadMeta(req) {
    const url = requestUrl(req);
    if (!url.searchParams.has("key")) return { ok: true, cache: null };
    const key = (url.searchParams.get("key") ?? "").trim();
    if (!CACHE_KEY_RE.test(key)) return { ok: false, message: "The cache key is not valid." };
    const part = Number(url.searchParams.get("part") ?? "1");
    const total = Number(url.searchParams.get("total") ?? "1");
    if (!Number.isInteger(part) || !Number.isInteger(total) || total < 1 || total > 500 || part < 1 || part > total) {
        return { ok: false, message: "The cache part is not valid." };
    }
    let uploadId = (url.searchParams.get("upload") ?? "").trim();
    if (!uploadId) uploadId = crypto.randomBytes(6).toString("hex");
    if (!UPLOAD_ID_RE.test(uploadId)) return { ok: false, message: "The upload id is not valid." };
    const contentType = (url.searchParams.get("type") ?? "application/octet-stream").trim();
    if (!TYPE_RE.test(contentType)) return { ok: false, message: "The content type is not valid." };
    return { ok: true, cache: { key, uploadId, part, total, contentType } };
}

function encodeType(contentType) {
    return Buffer.from(contentType, "utf8").toString("base64url");
}

function decodeType(encoded) {
    try {
        const value = Buffer.from(encoded, "base64url").toString("utf8");
        return TYPE_RE.test(value) ? value : null;
    }
    catch {
        return null;
    }
}

function cacheFilename(meta) {
    return `${CACHE_PREFIX}${meta.key}_${meta.uploadId}_${meta.part}of${meta.total}_${encodeType(meta.contentType)}.bin`;
}

function parseCacheFilename(name) {
    if (typeof name !== "string") return null;
    const match = CACHE_FILE_RE.exec(name);
    if (!match) return null;
    const part = Number(match[3]);
    const total = Number(match[4]);
    const contentType = decodeType(match[5]);
    if (!contentType || !Number.isInteger(part) || !Number.isInteger(total) || total < 1 || total > 500 || part < 1 || part > total) {
        return null;
    }
    return {
        key: match[1],
        uploadId: match[2],
        part,
        total,
        contentType,
    };
}

function completeParts(parts, total) {
    if (parts.size !== total) return null;
    const ids = [];
    for (let i = 1; i <= total; i++) {
        const id = parts.get(i);
        if (!id) return null;
        ids.push(id);
    }
    return ids;
}

function recordUpload(meta, messageId) {
    if (meta.total === 1) {
        cacheIndex.set(meta.key, {
            contentType: meta.contentType,
            parts: [messageId],
        });
        return;
    }
    let entry = partialUploads.get(meta.key);
    if (!entry || entry.uploadId !== meta.uploadId) {
        entry = {
            uploadId: meta.uploadId,
            total: meta.total,
            contentType: meta.contentType,
            parts: new Map(),
        };
        partialUploads.set(meta.key, entry);
    }
    entry.parts.set(meta.part, messageId);
    const ids = completeParts(entry.parts, entry.total);
    if (ids) {
        cacheIndex.set(meta.key, { contentType: entry.contentType, parts: ids });
        partialUploads.delete(meta.key);
    }
}

function indexEntry(res, entry) {
    sendJson(res, 200, {
        ok: true,
        contentType: entry.contentType,
        parts: entry.parts,
    });
}

function addCompleteGroups(groups, onlyKey) {
    for (const [key, byUpload] of groups) {
        if (onlyKey && key !== onlyKey) continue;
        if (cacheIndex.has(key)) continue;
        for (const group of byUpload.values()) {
            const ids = completeParts(group.parts, group.total);
            if (ids) {
                cacheIndex.set(key, { contentType: group.contentType, parts: ids });
                break;
            }
        }
    }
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
    const metaResult = uploadMeta(req);
    if (!metaResult.ok) {
        sendJson(res, 400, { ok: false, error: "bad_request", message: metaResult.message });
        return;
    }
    const meta = metaResult.cache;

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

    // The bytes are already encrypted by the browser or the cache client. The
    // name is random (or a hashed cache key) so Discord does not learn the
    // original file name.
    const name = meta
        ? cacheFilename(meta)
        : `pchat-${Date.now().toString(36)}-${crypto.randomBytes(6).toString("hex")}.bin`;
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
        if (meta) recordUpload(meta, message.id);
        console.log(`[pchat-files] Stored ${bytes.length} bytes for ${auth.uid} as message ${message.id}`);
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

async function scanForCacheKey(client, cfg, key) {
    if (cacheIndex.has(key)) {
        return { ok: true, entry: cacheIndex.get(key) };
    }
    if (lastFullScanAt && Date.now() - lastFullScanAt < FULL_SCAN_MISS_MS) {
        return { ok: true, entry: null };
    }
    const resolved = await resolveFilesChannel(client, cfg);
    if (!resolved.ok) return { ok: false, error: resolved.error };
    const channel = resolved.channel;
    if (!channel.messages || typeof channel.messages.fetch !== "function") {
        return { ok: false, error: "channel_not_readable" };
    }

    const groups = new Map();
    let before = null;
    let exhausted = false;
    try {
        for (let page = 0; page < SCAN_PAGES; page++) {
            const options = { limit: PAGE_SIZE };
            if (before) options.before = before;
            const batch = await channel.messages.fetch(options);
            const messages = [...batch.values()];
            if (messages.length === 0) {
                exhausted = true;
                break;
            }
            for (const message of messages) {
                const attachment = message?.attachments?.first?.();
                const parsed = parseCacheFilename(attachment?.name);
                if (!parsed) continue;
                let byUpload = groups.get(parsed.key);
                if (!byUpload) {
                    byUpload = new Map();
                    groups.set(parsed.key, byUpload);
                }
                let group = byUpload.get(parsed.uploadId);
                if (!group) {
                    group = {
                        total: parsed.total,
                        contentType: parsed.contentType,
                        parts: new Map(),
                    };
                    byUpload.set(parsed.uploadId, group);
                }
                if (group.total !== parsed.total) continue;
                if (!group.parts.has(parsed.part)) group.parts.set(parsed.part, message.id);
            }
            addCompleteGroups(groups, key);
            if (cacheIndex.has(key)) {
                return { ok: true, entry: cacheIndex.get(key) };
            }
            if (messages.length < PAGE_SIZE) {
                exhausted = true;
                break;
            }
            before = messages[messages.length - 1].id;
        }
    }
    catch (err) {
        console.error("[pchat-files] Cache lookup scan failed:", err?.message ?? err);
        return { ok: false, error: "channel_unavailable" };
    }
    if (exhausted) {
        addCompleteGroups(groups, null);
        lastFullScanAt = Date.now();
    }
    return { ok: true, entry: cacheIndex.get(key) ?? null };
}

async function handlePchatFileLookup(req, res, client, key) {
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
    if (!CACHE_KEY_RE.test(key)) {
        sendJson(res, 400, { ok: false, error: "bad_request", message: "The cache key is not valid." });
        return;
    }
    const result = await scanForCacheKey(client, cfg, key);
    if (!result.ok) {
        channelError(res, result.error);
        return;
    }
    if (!result.entry) {
        sendJson(res, 404, { ok: false, error: "not_found", message: "That cache file does not exist." });
        return;
    }
    indexEntry(res, result.entry);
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
        message = await withTimeout(channel.messages.fetch(fileId), MESSAGE_FETCH_TIMEOUT_MS, `message fetch ${fileId}`);
    }
    catch (err) {
        if (err?.code === 10008) {
            console.error(`[pchat-files] Message ${fileId} not found in the file channel.`);
            sendJson(res, 404, { ok: false, error: "not_found", message: "That file does not exist." });
            return;
        }
        console.error(`[pchat-files] Could not fetch message ${fileId}:`, err?.code ?? "", err?.message ?? err);
        if (err?.code === "timeout") {
            sendJson(res, 504, { ok: false, error: "timeout", message: "Discord did not answer in time. Try again." });
            return;
        }
        sendJson(res, 502, { ok: false, error: "delivery_failed", message: "Could not load that file." });
        return;
    }

    const attachment = message?.attachments?.first?.();
    if (!attachment?.url) {
        console.error(`[pchat-files] Message ${fileId} has no attachment.`);
        sendJson(res, 404, { ok: false, error: "not_found", message: "That file does not exist." });
        return;
    }

    const startedAt = Date.now();
    try {
        const upstream = await fetch(attachment.url, {
            cache: "no-store",
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        });
        if (!upstream.ok) {
            console.error(`[pchat-files] Discord returned ${upstream.status} for file ${fileId} (${attachment.name ?? "unknown"}, ${attachment.size ?? "unknown"} bytes).`);
            sendJson(res, 502, { ok: false, error: "delivery_failed", message: "Could not load that file." });
            return;
        }
        const bytes = Buffer.from(await upstream.arrayBuffer());
        console.log(`[pchat-files] Sent ${bytes.length} bytes for ${fileId} in ${Date.now() - startedAt} ms.`);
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
        const timedOut = err?.name === "TimeoutError" || err?.name === "AbortError";
        console.error(
            `[pchat-files] Download failed for ${fileId} after ${Date.now() - startedAt} ms (${attachment.name ?? "unknown"}, ${attachment.size ?? "unknown"} bytes):`,
            timedOut ? `upstream timed out after ${UPSTREAM_TIMEOUT_MS} ms` : `${err?.name ?? "Error"}: ${err?.message ?? err}`,
        );
        if (res.headersSent) {
            res.end();
            return;
        }
        if (timedOut) {
            sendJson(res, 504, { ok: false, error: "timeout", message: "Discord took too long to send the file. Try again." });
            return;
        }
        sendJson(res, 502, { ok: false, error: "delivery_failed", message: "Could not load that file." });
    }
}
