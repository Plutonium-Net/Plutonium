"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.clearVerifyCache = clearVerifyCache;
exports.verifyTokenWithKeys = verifyTokenWithKeys;
exports.verifyFirebaseToken = verifyFirebaseToken;
exports.verifyFirebaseTokenFor = verifyFirebaseTokenFor;
const crypto = require("node:crypto");
const config_1 = require("./config");
const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const JWKS_FALLBACK_TTL_MS = 6 * 60 * 60 * 1000;
const PROJECT_ID_MISS_TTL_MS = 10 * 60 * 1000;
const CLOCK_SKEW_SECONDS = 120;
let jwks = null;
let jwksAt = 0;
let jwksTtlMs = JWKS_FALLBACK_TTL_MS;
let jwksInFlight = null;
let projectId = null;
let projectIdMissAt = 0;
let projectIdInFlight = null;
function clearVerifyCache() {
    jwks = null;
    jwksAt = 0;
    jwksInFlight = null;
    projectId = null;
    projectIdMissAt = 0;
    projectIdInFlight = null;
}
function maxAgeMs(header) {
    const match = /(?:^|,)\s*max-age=(\d+)/i.exec(header ?? "");
    if (!match)
        return JWKS_FALLBACK_TTL_MS;
    const seconds = Number(match[1]);
    if (!Number.isFinite(seconds) || seconds <= 0)
        return JWKS_FALLBACK_TTL_MS;
    return Math.min(Math.max(seconds * 1000, 5 * 60 * 1000), 24 * 60 * 60 * 1000);
}
async function loadKeySet() {
    if (jwks && Date.now() - jwksAt < jwksTtlMs)
        return jwks;
    if (jwksInFlight)
        return jwksInFlight;
    jwksInFlight = fetch(JWKS_URL, { cache: "no-store" })
        .then(async (res) => {
        if (!res.ok)
            throw new Error(`HTTP ${res.status}`);
        const body = await res.json();
        if (!body || !Array.isArray(body.keys))
            throw new Error("malformed JWK set");
        jwks = body.keys;
        jwksAt = Date.now();
        jwksTtlMs = maxAgeMs(res.headers.get("cache-control"));
        return jwks;
    })
        .catch((err) => {
        if (jwks)
            return jwks;
        throw err;
    })
        .finally(() => {
        jwksInFlight = null;
    });
    return jwksInFlight;
}
async function resolveProjectId() {
    if (config_1.config.firebaseProjectId)
        return config_1.config.firebaseProjectId;
    if (projectId)
        return projectId;
    if (!config_1.config.firebaseConfigUrl)
        return null;
    if (Date.now() - projectIdMissAt < PROJECT_ID_MISS_TTL_MS)
        return null;
    if (projectIdInFlight)
        return projectIdInFlight;
    projectIdInFlight = fetch(config_1.config.firebaseConfigUrl, { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((body) => {
        projectId = body && typeof body.projectId === "string" && body.projectId ? body.projectId : null;
        if (!projectId)
            projectIdMissAt = Date.now();
        return projectId;
    })
        .catch(() => {
        projectIdMissAt = Date.now();
        return null;
    })
        .finally(() => {
        projectIdInFlight = null;
    });
    return projectIdInFlight;
}
function decodeSegment(segment) {
    return JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
}
function verifyTokenWithKeys(token, keySet, expectedProjectId, nowSeconds = Math.floor(Date.now() / 1000)) {
    if (typeof token !== "string" || token.length < 20 || token.length > 8192)
        return { verified: false, reason: "malformed" };
    const parts = token.split(".");
    if (parts.length !== 3)
        return { verified: false, reason: "malformed" };
    let header, payload;
    try {
        header = decodeSegment(parts[0]);
        payload = decodeSegment(parts[1]);
    }
    catch (_) {
        return { verified: false, reason: "malformed" };
    }
    if (!header || header.alg !== "RS256" || typeof header.kid !== "string")
        return { verified: false, reason: "unsupported_algorithm" };
    if (!payload || !Number.isFinite(payload.exp) || payload.exp <= nowSeconds)
        return { verified: false, reason: "expired" };
    if (Number.isFinite(payload.iat) && payload.iat > nowSeconds + CLOCK_SKEW_SECONDS)
        return { verified: false, reason: "issued_in_future" };
    if (typeof payload.sub !== "string" || payload.sub === "")
        return { verified: false, reason: "no_subject" };
    if (!expectedProjectId)
        return { verified: false, reason: "project_id_unavailable" };
    if (payload.aud !== expectedProjectId)
        return { verified: false, reason: "wrong_audience" };
    if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`)
        return { verified: false, reason: "wrong_issuer" };
    const jwk = (keySet ?? []).find((candidate) => candidate && candidate.kid === header.kid);
    if (!jwk)
        return { verified: false, reason: "unknown_key" };
    let key;
    try {
        key = crypto.createPublicKey({ key: jwk, format: "jwk" });
    }
    catch (_) {
        return { verified: false, reason: "bad_key" };
    }
    let signature;
    try {
        signature = Buffer.from(parts[2], "base64url");
    }
    catch (_) {
        return { verified: false, reason: "malformed" };
    }
    let valid = false;
    try {
        valid = crypto.verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), key, signature);
    }
    catch (_) {
        return { verified: false, reason: "bad_signature" };
    }
    if (!valid)
        return { verified: false, reason: "bad_signature" };
    const emailVerified = payload.email_verified === true || payload.email_verified === "true";
    return {
        verified: true,
        uid: payload.sub,
        email: emailVerified && typeof payload.email === "string" ? payload.email.toLowerCase() : null,
        displayName: typeof payload.name === "string" && payload.name ? payload.name : null,
    };
}
async function verifyFirebaseToken(token) {
    if (typeof token !== "string" || token.length < 20)
        return { verified: false, reason: "absent" };
    let keySet;
    let expected;
    try {
        expected = await resolveProjectId();
        if (!expected)
            return { verified: false, reason: "project_id_unavailable" };
        keySet = await loadKeySet();
    }
    catch (err) {
        console.warn("[feedback] Could not load the token verification keys:", err?.message ?? err);
        return { verified: false, reason: "keys_unavailable" };
    }
    return verifyTokenWithKeys(token, keySet, expected);
}
// The same check against an explicit project. The verification site lives in its
// own Firebase project, so its ID tokens must be checked against that audience
// instead of the feedback project's.
async function verifyFirebaseTokenFor(token, projectId) {
    if (typeof token !== "string" || token.length < 20)
        return { verified: false, reason: "absent" };
    if (!projectId)
        return { verified: false, reason: "project_id_unavailable" };
    let keySet;
    try {
        keySet = await loadKeySet();
    }
    catch (err) {
        console.warn("[verify] Could not load the token verification keys:", err?.message ?? err);
        return { verified: false, reason: "keys_unavailable" };
    }
    return verifyTokenWithKeys(token, keySet, projectId);
}
