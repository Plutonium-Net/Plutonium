"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.encodeValue = encodeValue;
exports.decodeValue = decodeValue;
exports.encodeFields = encodeFields;
exports.decodeFields = decodeFields;
exports.readDocument = readDocument;
exports.listDocuments = listDocuments;
exports.writeDocument = writeDocument;
exports.deleteDocument = deleteDocument;
exports.isPreconditionFailure = isPreconditionFailure;
exports.isConfigured = isConfigured;
exports.resetFirestore = resetFirestore;
const crypto = require("node:crypto");
const config_1 = require("./config");
// A deliberately small Firestore REST client, so the bot needs no SDK
// dependency. It does exactly three things: turn our plain objects into
// Firestore's typed values and back, authenticate, and move single documents.
// Everything above it (verify-store.js) works in plain JSON.
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/datastore";
const DOCUMENTS_BASE = "https://firestore.googleapis.com/v1/projects";
// Refresh the OAuth token five minutes early so a long request can't start on
// a token that expires mid-flight.
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;
const DEFAULT_TOKEN_TTL_SECONDS = 3600;
function base64url(value) {
    return Buffer.from(value).toString("base64url");
}
function warn(...args) {
    console.warn("[firestore]", ...args);
}
function text(value) {
    return typeof value === "string" && value.length > 0 ? value : null;
}
// --- typed values -----------------------------------------------------------
// We support what this bot actually stores. An unknown type decodes to null
// rather than throwing, so a hand-edited document can't take the bot down.
function encodeValue(value) {
    if (value === null || value === undefined)
        return { nullValue: null };
    if (typeof value === "string")
        return { stringValue: value };
    if (typeof value === "boolean")
        return { booleanValue: value };
    if (typeof value === "number") {
        if (!Number.isFinite(value))
            return { nullValue: null };
        return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
    }
    // Dates become real Firestore timestamps, which is what a TTL policy
    // requires. Anything else time-like is stored as a number by the caller.
    if (value instanceof Date)
        return { timestampValue: value.toISOString() };
    if (Array.isArray(value))
        return { arrayValue: { values: value.map(encodeValue) } };
    if (typeof value === "object")
        return { mapValue: { fields: encodeFields(value) } };
    return { nullValue: null };
}
function decodeValue(value) {
    if (!value || typeof value !== "object")
        return null;
    if ("nullValue" in value)
        return null;
    if ("stringValue" in value)
        return value.stringValue;
    if ("booleanValue" in value)
        return value.booleanValue === true;
    if ("integerValue" in value)
        return Number(value.integerValue);
    if ("doubleValue" in value)
        return Number(value.doubleValue);
    if ("timestampValue" in value)
        return value.timestampValue;
    if ("arrayValue" in value)
        return (value.arrayValue?.values ?? []).map(decodeValue);
    if ("mapValue" in value)
        return decodeFields(value.mapValue?.fields ?? {});
    return null;
}
function encodeFields(data) {
    const fields = {};
    for (const [key, value] of Object.entries(data ?? {})) {
        // undefined means "leave this field alone", which is how callers express
        // a partial update without spelling out update masks by hand.
        if (value === undefined)
            continue;
        fields[key] = encodeValue(value);
    }
    return fields;
}
function decodeFields(fields) {
    const data = {};
    for (const [key, value] of Object.entries(fields ?? {})) {
        data[key] = decodeValue(value);
    }
    return data;
}
// --- auth -------------------------------------------------------------------
// The preferred path is a service-account key, which keeps working after the
// database is locked down to server access only. Without one the client falls
// back to the project's public web API key, which only works while the rules
// allow public access.
function serviceAccount() {
    const email = config_1.config.verifyFirebaseClientEmail;
    let key = config_1.config.verifyFirebasePrivateKey;
    if (!email || !key)
        return null;
    // Env values (Render, .env files) often carry the PEM with literal \n.
    if (key.includes("\\n"))
        key = key.replace(/\\n/g, "\n");
    return { email, key };
}
let cachedToken = null;
let cachedTokenExpiresAt = 0;
let tokenInFlight = null;
function resetFirestore() {
    cachedToken = null;
    cachedTokenExpiresAt = 0;
    tokenInFlight = null;
}
function signedAssertion(account, nowSeconds) {
    const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claims = base64url(JSON.stringify({
        iss: account.email,
        scope: SCOPE,
        aud: TOKEN_URL,
        iat: nowSeconds,
        exp: nowSeconds + DEFAULT_TOKEN_TTL_SECONDS,
    }));
    const signature = crypto
        .createSign("RSA-SHA256")
        .update(`${header}.${claims}`)
        .sign(account.key)
        .toString("base64url");
    return `${header}.${claims}.${signature}`;
}
// Returns an OAuth access token, or null when the bot is running on the public
// API key instead.
async function serviceToken() {
    const account = serviceAccount();
    if (!account)
        return null;
    const now = Date.now();
    if (cachedToken && now < cachedTokenExpiresAt)
        return cachedToken;
    if (tokenInFlight)
        return tokenInFlight;
    tokenInFlight = (async () => {
        const assertion = signedAssertion(account, Math.floor(now / 1000));
        const body = new URLSearchParams({
            grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
            assertion,
        });
        const res = await fetch(TOKEN_URL, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: body.toString(),
            cache: "no-store",
        });
        if (!res.ok)
            throw new Error(`service-account token exchange failed with HTTP ${res.status}`);
        const payload = await res.json();
        if (!payload?.access_token)
            throw new Error("service-account token exchange returned no access_token");
        cachedToken = payload.access_token;
        const ttl = Number(payload.expires_in) > 60 ? Number(payload.expires_in) : DEFAULT_TOKEN_TTL_SECONDS;
        cachedTokenExpiresAt = Date.now() + ttl * 1000 - TOKEN_REFRESH_MARGIN_MS;
        return cachedToken;
    })().finally(() => {
        tokenInFlight = null;
    });
    return tokenInFlight;
}
function isConfigured() {
    return Boolean(config_1.config.verifyFirebaseProjectId) && Boolean(serviceAccount() || config_1.config.verifyFirebaseApiKey);
}
// --- documents --------------------------------------------------------------
// Firestore reports a failed write precondition as a 400 with the status
// FAILED_PRECONDITION (transactions use 409/ABORTED); both mean "someone else
// changed this document first".
function isPreconditionFailure(result) {
    if (!result || result.ok)
        return false;
    return result.error === 409 || result.reason === "FAILED_PRECONDITION" || result.reason === "ABORTED";
}
async function request(method, path, options = {}) {
    if (!isConfigured())
        return { ok: false, error: "not_configured" };
    let token;
    try {
        token = await serviceToken();
    }
    catch (err) {
        warn("Could not mint a service-account token:", err?.message ?? err);
        return { ok: false, error: "auth" };
    }
    const url = new URL(`${DOCUMENTS_BASE}/${encodeURIComponent(config_1.config.verifyFirebaseProjectId)}` +
        `/databases/(default)/documents/${path}`);
    for (const [name, value] of Object.entries(options.query ?? {})) {
        for (const item of Array.isArray(value) ? value : [value]) {
            if (item === undefined || item === null)
                continue;
            url.searchParams.append(name, String(item));
        }
    }
    if (!token)
        url.searchParams.set("key", config_1.config.verifyFirebaseApiKey);
    // Preconditions are query parameters on the REST patch method, not part of
    // the document body. A precondition makes consumption race-safe: the write
    // only lands if the document still looks exactly like the copy the caller
    // read, and a document that vanished can't be resurrected.
    if (options.updateTime)
        url.searchParams.set("currentDocument.updateTime", options.updateTime);
    else if (options.exists)
        url.searchParams.set("currentDocument.exists", "true");
    const body = options.fields ? { fields: encodeFields(options.fields) } : undefined;
    const headers = { "Content-Type": "application/json" };
    if (token)
        headers.Authorization = `Bearer ${token}`;
    let res;
    try {
        res = await fetch(url, {
            method,
            headers,
            body: body ? JSON.stringify(body) : undefined,
            cache: "no-store",
        });
    }
    catch (err) {
        warn(`${method} ${path} failed:`, err?.message ?? err);
        return { ok: false, error: "network" };
    }
    const text = await res.text();
    let payload = null;
    if (text) {
        try {
            payload = JSON.parse(text);
        }
        catch (_) {
            payload = null;
        }
    }
    // A 404 means "no such document". For a read or a delete that is a normal
    // answer; for a write it is a failure (a conditional write against a
    // document that vanished must not look like a success), so only the callers
    // that expect it opt in.
    if (res.status === 404) {
        if (options.missingOk)
            return { ok: true, missing: true, data: null };
        return { ok: false, error: 404, reason: "NOT_FOUND", message: payload?.error?.message ?? null };
    }
    if (!res.ok) {
        return {
            ok: false,
            error: res.status,
            reason: payload?.error?.status ?? null,
            message: payload?.error?.message ?? null,
        };
    }
    return { ok: true, missing: false, data: payload };
}
// Reads one document. A missing document is not an error: the caller gets
// `missing: true` and a null payload.
async function readDocument(path) {
    return request("GET", path, { missingOk: true });
}
// Lists one collection a page at a time. A collection that holds nothing (or
// does not exist yet) comes back as an empty page, not an error. Each document
// is decoded into plain fields plus the document id.
async function listDocuments(path, options = {}) {
    const fetched = await request("GET", path, {
        query: {
            pageSize: Number.isFinite(options.pageSize) ? Math.trunc(options.pageSize) : undefined,
            pageToken: text(options.pageToken),
        },
    });
    if (!fetched.ok)
        return fetched;
    const documents = (fetched.data?.documents ?? []).map((document) => ({
        id: String(document.name ?? "").split("/").pop(),
        ...decodeFields(document.fields ?? {}),
    }));
    return { ok: true, documents, nextPageToken: text(fetched.data?.nextPageToken) };
}
// Writes the given fields to one document, creating it when absent. Only the
// fields passed in are touched. `updateTime` (from a previous read) or
// `exists: true` attach a precondition that fails the write when the document
// has changed since, or does not exist at all.
async function writeDocument(path, fields, options = {}) {
    const keys = Object.keys(fields ?? {}).filter((key) => fields[key] !== undefined);
    const query = { ...(options.query ?? {}) };
    if (keys.length > 0 && options.masked !== false)
        query["updateMask.fieldPaths"] = keys;
    return request("PATCH", path, {
        fields,
        query,
        updateTime: options.updateTime,
        exists: options.exists,
    });
}
async function deleteDocument(path) {
    return request("DELETE", path, { missingOk: true });
}
