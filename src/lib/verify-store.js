"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hashToken = hashToken;
exports.readState = readState;
exports.writeState = writeState;
exports.clearState = clearState;
exports.writeLink = writeLink;
exports.readLink = readLink;
exports.consumeLink = consumeLink;
exports.releaseLink = releaseLink;
exports.writeVerifiedUser = writeVerifiedUser;
exports.isVerifiedForGuild = isVerifiedForGuild;
exports.listVerifiedUsers = listVerifiedUsers;
exports.resetStoreCache = resetStoreCache;
const crypto = require("node:crypto");
const firestore_1 = require("./firestore");
// The documents the verification system keeps. This is the only module that
// knows their shape; everything else works in plain objects.
//
//   state/verification   panel + daily-ping bookkeeping (one document)
//   verifyLinks/{hash}   one pending link, keyed by SHA-256 of the token
//   verifiedUsers/{id}   one document per member who passed the check
//
// Only the hash of a link token is stored. The database may be world-readable,
// and the token is the only thing that proves a member earned a link, so the
// raw value never lands here.
const STATE_PATH = "state/verification";
const LINKS_COLLECTION = "verifyLinks";
const USERS_COLLECTION = "verifiedUsers";
// The REST list method cannot filter, so a roster read walks whole pages and
// filters here. The cap keeps one command from reading a runaway collection.
const LIST_PAGE_SIZE = 300;
const LIST_MAX_DOCUMENTS = 5000;
// The panel channel is checked on every message, so the state document is
// cached briefly instead of being fetched per message.
const STATE_CACHE_MS = 60 * 1000;
let cachedState = null;
let cacheLoaded = false;
let cachedAt = 0;
let warnedUnavailable = false;
function hashToken(token) {
    return crypto.createHash("sha256").update(String(token)).digest("hex");
}
function text(value) {
    return typeof value === "string" && value.length > 0 ? value : null;
}
function normalizeState(data) {
    if (!data)
        return null;
    return {
        panelChannelId: text(data.panelChannelId),
        panelMessageId: text(data.panelMessageId),
        pingMessageId: text(data.pingMessageId),
        lastPingDate: text(data.lastPingDate),
    };
}
function stateFromDocument(fields) {
    const data = (0, firestore_1.decodeFields)(fields ?? {});
    // A document that exists but holds no panel channel is the same as no
    // document at all: the panel was never set up, or was disabled.
    return text(data.panelChannelId) ? normalizeState(data) : null;
}
function storageError(error) {
    return error === "not_configured" ? "not_configured" : "storage";
}
async function readState(options = {}) {
    const fresh = options.fresh === true;
    if (!fresh && cacheLoaded && Date.now() - cachedAt < STATE_CACHE_MS) {
        return { ok: true, state: cachedState, cached: true };
    }
    const result = await (0, firestore_1.readDocument)(STATE_PATH);
    if (!result.ok) {
        if (!warnedUnavailable) {
            warnedUnavailable = true;
            console.warn(`[verify] Firestore is unreachable (${result.error}); using the last known panel state.`);
        }
        return { ok: false, error: storageError(result.error), state: cachedState };
    }
    warnedUnavailable = false;
    cachedState = result.missing ? null : stateFromDocument(result.data?.fields);
    cacheLoaded = true;
    cachedAt = Date.now();
    return { ok: true, state: cachedState };
}
async function writeState(patch) {
    const fields = { ...patch, updatedAt: Date.now() };
    const result = await (0, firestore_1.writeDocument)(STATE_PATH, fields);
    if (!result.ok)
        return { ok: false, error: storageError(result.error) };
    cachedState = normalizeState({ ...(cachedState ?? {}), ...fields });
    cacheLoaded = true;
    cachedAt = Date.now();
    return { ok: true, state: cachedState };
}
async function clearState() {
    const result = await (0, firestore_1.deleteDocument)(STATE_PATH);
    // Even a failed delete clears the cache: enforcement must stop the moment an
    // operator disables the panel, and a stale cache would keep deleting.
    cachedState = null;
    cacheLoaded = true;
    cachedAt = Date.now();
    if (!result.ok)
        return { ok: false, error: storageError(result.error) };
    return { ok: true };
}
async function writeLink(hash, link) {
    const result = await (0, firestore_1.writeDocument)(`${LINKS_COLLECTION}/${hash}`, {
        userId: link.userId,
        guildId: link.guildId,
        createdAt: Date.now(),
        expiresAt: link.expiresAt,
        used: false,
    });
    if (!result.ok)
        return { ok: false, error: storageError(result.error) };
    return { ok: true };
}
async function readLink(hash) {
    const result = await (0, firestore_1.readDocument)(`${LINKS_COLLECTION}/${hash}`);
    if (!result.ok)
        return { ok: false, error: storageError(result.error) };
    if (result.missing)
        return { ok: true, link: null, updateTime: null };
    const data = (0, firestore_1.decodeFields)(result.data?.fields ?? {});
    return {
        ok: true,
        updateTime: text(result.data?.updateTime),
        link: {
            userId: text(data.userId),
            guildId: text(data.guildId),
            expiresAt: Number.isFinite(data.expiresAt) ? Number(data.expiresAt) : null,
            used: data.used === true,
        },
    };
}
// Single-use consumption. The precondition means two callbacks racing on the
// same link can't both succeed: the loser sees a conflict, not a second grant.
async function consumeLink(hash, updateTime) {
    const result = await (0, firestore_1.writeDocument)(`${LINKS_COLLECTION}/${hash}`, { used: true, usedAt: Date.now() }, { updateTime: updateTime ?? undefined, exists: !updateTime });
    if (result.ok)
        return { ok: true };
    // A link deleted out from under us conflicts just like a link someone else
    // already consumed: either way it must not grant anything.
    if (result.error === 404 || (0, firestore_1.isPreconditionFailure)(result))
        return { ok: false, error: "conflict" };
    return { ok: false, error: storageError(result.error) };
}
// Hands a link back when the role change failed, so the member can retry
// instead of being locked out by a link that was consumed for nothing.
async function releaseLink(hash) {
    const result = await (0, firestore_1.writeDocument)(`${LINKS_COLLECTION}/${hash}`, { used: false, usedAt: null });
    if (!result.ok)
        return { ok: false, error: storageError(result.error) };
    return { ok: true };
}
async function writeVerifiedUser(userId, record = {}) {
    const result = await (0, firestore_1.writeDocument)(`${USERS_COLLECTION}/${userId}`, {
        verifiedAt: Date.now(),
        method: record.method ?? "captcha",
        guildId: record.guildId ?? null,
    });
    if (!result.ok)
        return { ok: false, error: storageError(result.error) };
    return { ok: true };
}
// Every verified record carries the guild it was earned in, so a roster read
// filters on it. Kept pure so the smoke script can exercise it without network.
function isVerifiedForGuild(document, guildId) {
    return Boolean(guildId) && document?.guildId === guildId;
}
function verifiedUserFromDocument(document) {
    return {
        userId: document.id,
        verifiedAt: Number.isFinite(document.verifiedAt) ? Number(document.verifiedAt) : null,
        method: text(document.method),
        guildId: text(document.guildId),
    };
}
// The roster behind /verified, newest first. Documents from other guilds (and
// legacy records with no guild) are left out, so the command never names a
// member this server did not verify.
async function listVerifiedUsers(options = {}) {
    const guildId = text(options.guildId);
    if (!guildId)
        return { ok: false, error: "no_guild" };
    const users = [];
    let pageToken = null;
    let scanned = 0;
    let truncated = false;
    do {
        const page = await (0, firestore_1.listDocuments)(USERS_COLLECTION, { pageSize: LIST_PAGE_SIZE, pageToken });
        if (!page.ok)
            return { ok: false, error: storageError(page.error) };
        for (const document of page.documents) {
            scanned += 1;
            if (isVerifiedForGuild(document, guildId))
                users.push(verifiedUserFromDocument(document));
        }
        pageToken = page.nextPageToken;
        if (scanned >= LIST_MAX_DOCUMENTS && pageToken) {
            truncated = true;
            break;
        }
    } while (pageToken);
    users.sort((a, b) => (b.verifiedAt ?? 0) - (a.verifiedAt ?? 0));
    return { ok: true, users, scanned, truncated };
}
function resetStoreCache() {
    cachedState = null;
    cacheLoaded = false;
    cachedAt = 0;
    warnedUnavailable = false;
}
