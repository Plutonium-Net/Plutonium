"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CATEGORIES = void 0;
exports.isEnabled = isEnabled;
exports.isConfigured = isConfigured;
exports.documentId = documentId;
exports.logEvent = logEvent;
exports.auditStatus = auditStatus;
exports.flush = flush;
exports.entryFromDocument = entryFromDocument;
exports.readEntries = readEntries;
exports.statusIcon = statusIcon;
exports.resetAuditLog = resetAuditLog;
const crypto = require("node:crypto");
const config_1 = require("./config");
const firestore = require("./firestore");
// Everything the bot does, written to one Firestore collection so it can be
// read back from Discord with /logs. This is an append-only log: nothing here
// is ever updated, and nothing reads it on the hot path.
//
//   botLogs/{inverted-timestamp-random}   one document per event
//
// Document ids count *down* from a fixed ceiling, because the REST list method
// returns documents sorted by id and cannot sort by a field. The newest entry
// therefore always has the smallest id and arrives first, with no index and no
// query language involved.
//
// Writes are queued and fire-and-forget: a slow or broken database must never
// delay, fail, or change the behaviour of the thing being logged.
const COLLECTION = "botLogs";
const ID_CEILING = 10_000_000_000_000;
const MAX_QUEUE = 500;
const CONCURRENCY = 2;
const LIST_PAGE_SIZE = 300;
const MAX_SCAN = 1000;
const MAX_ACTION = 80;
const MAX_DETAIL = 500;
const FLUSH_POLL_MS = 5;
const STATUSES = new Set(["ok", "error", "denied", "skipped"]);
// The categories /logs offers in autocomplete. Logging is not restricted to
// this list: a new caller can pass any short string and it is stored as-is.
const CATEGORIES = [
    "command",
    "interaction",
    "gateway",
    "welcome",
    "verify",
    "announcements",
    "status",
    "presence",
    "icons",
    "profile",
    "theme",
    "registration",
    "error",
    "system",
];
exports.CATEGORIES = CATEGORIES;
let queue = [];
let active = 0;
let written = 0;
let failed = 0;
let dropped = 0;
let lastError = null;
let warnedFailure = false;
function isEnabled() {
    return config_1.config.auditLogEnabled;
}
function isConfigured() {
    return firestore.isConfigured();
}
function text(value) {
    return typeof value === "string" && value.length > 0 ? value : null;
}
function clip(value, max) {
    if (typeof value !== "string")
        return null;
    const trimmed = value.trim();
    if (trimmed.length === 0)
        return null;
    return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
}
// The id is the whole ordering scheme, so it is worth keeping pure and small:
// an inverted, zero-padded timestamp, plus a suffix so two events in the same
// millisecond cannot collide.
function documentId(at, suffix) {
    const inverted = ID_CEILING - Math.trunc(at);
    const tail = typeof suffix === "string" && suffix.length > 0
        ? suffix
        : crypto.randomBytes(3).toString("hex");
    return `${String(inverted).padStart(13, "0")}-${tail}`;
}
function record(event) {
    const at = Date.now();
    return {
        at,
        expireAt: config_1.config.auditLogRetentionDays > 0
            ? new Date(at + config_1.config.auditLogRetentionDays * 86_400_000)
            : null,
        category: clip(event.category, 40) ?? "system",
        action: clip(event.action, MAX_ACTION) ?? "event",
        status: STATUSES.has(event.status) ? event.status : "ok",
        // undefined, not null: encodeFields skips those keys, so a document only
        // carries the fields that actually apply to its event.
        detail: clip(event.detail, MAX_DETAIL) ?? undefined,
        actorId: clip(event.actorId, 32) ?? undefined,
        actorTag: clip(event.actorTag, 80) ?? undefined,
        guildId: clip(event.guildId, 32) ?? undefined,
        guildName: clip(event.guildName, 100) ?? undefined,
        channelId: clip(event.channelId, 32) ?? undefined,
        durationMs: Number.isFinite(event.durationMs) ? Math.round(event.durationMs) : undefined,
    };
}
async function write(entry) {
    let result;
    try {
        result = await firestore.writeDocument(`${COLLECTION}/${documentId(entry.at)}`, entry);
    }
    catch (err) {
        result = { ok: false, error: "network", message: err instanceof Error ? err.message : String(err) };
    }
    if (result.ok) {
        written += 1;
        warnedFailure = false;
        return;
    }
    failed += 1;
    lastError = result.error ?? "unknown";
    if (!warnedFailure) {
        warnedFailure = true;
        console.warn(`[audit] Couldn't write an entry to Firestore (${lastError}); events are being dropped.`);
    }
}
function pump() {
    while (active < CONCURRENCY && queue.length > 0) {
        const entry = queue.shift();
        active += 1;
        write(entry)
            .catch(() => { })
            .finally(() => {
            active -= 1;
            pump();
        });
    }
}
// Records one event. Returns false when logging is off or unconfigured, so a
// caller *can* inspect the outcome, but callers never need to.
function logEvent(event) {
    if (!isEnabled() || !isConfigured())
        return false;
    if (queue.length >= MAX_QUEUE) {
        // Dropping the oldest pending entry keeps one burst from growing an
        // unbounded queue in a process that is already in trouble.
        queue.shift();
        dropped += 1;
    }
    queue.push(record(event));
    pump();
    return true;
}
function auditStatus() {
    return {
        enabled: isEnabled(),
        configured: isConfigured(),
        pending: queue.length,
        inFlight: active,
        written,
        failed,
        dropped,
        lastError,
        retentionDays: config_1.config.auditLogRetentionDays,
    };
}
// Waits for the queue to drain. Only used by tests and shutdown paths; normal
// callers fire and forget.
async function flush() {
    pump();
    while (active > 0 || queue.length > 0) {
        await new Promise((resolve) => setTimeout(resolve, FLUSH_POLL_MS));
    }
    return auditStatus();
}
function entryFromDocument(document) {
    if (!document || typeof document !== "object")
        return null;
    const at = Number.isFinite(document.at)
        ? Number(document.at)
        : Date.parse(typeof document.atIso === "string" ? document.atIso : "");
    if (!Number.isFinite(at))
        return null;
    return {
        id: text(document.id),
        at,
        category: text(document.category) ?? "system",
        action: text(document.action) ?? "event",
        status: text(document.status) ?? "ok",
        detail: text(document.detail),
        actorId: text(document.actorId),
        actorTag: text(document.actorTag),
        guildId: text(document.guildId),
        guildName: text(document.guildName),
        channelId: text(document.channelId),
        durationMs: Number.isFinite(document.durationMs) ? Number(document.durationMs) : null,
    };
}
// Reads newest-first entries, walking pages and filtering in code because the
// REST list method cannot filter. `want` is how many matching entries the
// caller needs before it can stop scanning.
async function readEntries(options = {}) {
    if (!isConfigured())
        return { ok: false, error: "not_configured", entries: [], scanned: 0, hasMore: false, truncated: false };
    const want = Math.max(1, Math.trunc(options.want ?? 10));
    // The scan cap is not raised to `want`: a request for page 400 of 25 must
    // still read at most MAX_SCAN documents and report the truncation.
    const requestedScan = Math.trunc(options.maxScan ?? MAX_SCAN);
    const maxScan = requestedScan > 0 ? requestedScan : MAX_SCAN;
    const match = typeof options.match === "function" ? options.match : null;
    const entries = [];
    let pageToken = null;
    let scanned = 0;
    let hasMore = false;
    let truncated = false;
    for (;;) {
        const page = await firestore.listDocuments(COLLECTION, { pageSize: LIST_PAGE_SIZE, pageToken });
        if (!page.ok) {
            return {
                ok: false,
                error: page.error === "not_configured" ? "not_configured" : "storage",
                entries,
                scanned,
                hasMore: false,
                truncated: false,
            };
        }
        // Already newest-first, but do not depend on it: the id *is* the order.
        const documents = [...page.documents].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        for (let index = 0; index < documents.length; index += 1) {
            if (scanned >= maxScan) {
                truncated = true;
                break;
            }
            scanned += 1;
            const entry = entryFromDocument(documents[index]);
            if (!entry)
                continue;
            if (match && !match(entry))
                continue;
            entries.push(entry);
            if (entries.length >= want) {
                hasMore = index < documents.length - 1 || Boolean(page.nextPageToken) || truncated;
                return { ok: true, entries, scanned, hasMore, truncated };
            }
        }
        if (truncated)
            break;
        pageToken = page.nextPageToken;
        if (!pageToken)
            break;
    }
    return { ok: true, entries, scanned, hasMore, truncated };
}
function statusIcon(status) {
    if (status === "error")
        return "❌";
    if (status === "denied")
        return "⛔";
    if (status === "skipped")
        return "⏭️";
    return "✅";
}
function resetAuditLog() {
    queue = [];
    active = 0;
    written = 0;
    failed = 0;
    dropped = 0;
    lastError = null;
    warnedFailure = false;
}
