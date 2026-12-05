"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.handleVerifyCompleteRequest = handleVerifyCompleteRequest;
const crypto = require("node:crypto");
const config_1 = require("./config");
const verify_1 = require("./verify");
const feedback_1 = require("./feedback");
const turnstile_1 = require("./turnstile");
const verification_1 = require("./verification");
const verify_store_1 = require("./verify-store");
// The endpoint the captcha site calls once someone passes the check. The site
// never says who to verify: that comes from the signed link token alone.
const MAX_BYTES = 8 * 1024;
const BEARER = /^Bearer\s+(.+)$/i;
function sendJson(res, status, body) {
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
    });
    res.end(`${JSON.stringify(body)}\n`);
}
function readBody(req, maxBytes) {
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
            resolve(Buffer.concat(chunks).toString("utf8"));
        });
        req.on("error", (err) => {
            if (done)
                return;
            done = true;
            reject(err);
        });
    });
}
function bearerToken(req) {
    const header = req.headers.authorization;
    const value = Array.isArray(header) ? header[0] : header;
    if (typeof value !== "string")
        return null;
    const match = BEARER.exec(value.trim());
    return match ? match[1].trim() : null;
}
function constantTimeEquals(a, b) {
    const given = Buffer.from(String(a));
    const wanted = Buffer.from(String(b));
    return given.length === wanted.length && crypto.timingSafeEqual(given, wanted);
}
// Accepts either the shared secret or a Firebase ID token issued for the
// verification project. A token that fails verification is a hard rejection:
// unlike the feedback intake there is no guest fallback here, because passing
// this check grants a role.
async function authorize(req) {
    const secret = config_1.config.verifyCallbackSecret;
    const header = req.headers["x-verify-secret"];
    const given = Array.isArray(header) ? header[0] : header;
    if (secret && typeof given === "string" && given.length > 0 && constantTimeEquals(given, secret)) {
        return { ok: true, method: "secret" };
    }
    const token = bearerToken(req);
    if (!token)
        return { ok: false, reason: "missing_credentials" };
    const identity = await (0, verify_1.verifyFirebaseTokenFor)(token, config_1.config.verifyFirebaseProjectId);
    if (!identity.verified)
        return { ok: false, reason: identity.reason ?? "invalid_token" };
    return { ok: true, method: "firebase", uid: identity.uid };
}
async function handleVerifyCompleteRequest(req, res, client) {
    // No per-IP limit: a member on a shared connection was refused because of
    // somebody else's clicks. The gates that matter are per-caller and
    // per-link — a Firebase ID token, the captcha, and a single-use signed link
    // that only Discord can mint — and none of them are shared between members.
    const ip = (0, feedback_1.clientIp)(req);
    const auth = await authorize(req);
    if (!auth.ok) {
        console.warn(`[verify] Rejected a completion callback from ${ip}: ${auth.reason}`);
        sendJson(res, 401, {
            ok: false,
            error: "unauthorized",
            message: "Send a valid Firebase ID token or the verification secret.",
        });
        return;
    }
    if (!config_1.config.verifyTokenSecret) {
        sendJson(res, 503, {
            ok: false,
            error: "not_configured",
            message: "Verification is not configured on the bot yet.",
        });
        return;
    }
    let raw;
    try {
        raw = await readBody(req, MAX_BYTES);
    }
    catch (err) {
        if (err?.code === "too_large") {
            sendJson(res, 413, { ok: false, error: "too_large", message: "That request body is too big." });
            return;
        }
        sendJson(res, 400, { ok: false, error: "read_failed", message: "Could not read the request body." });
        return;
    }
    let payload;
    try {
        payload = JSON.parse(raw || "{}");
    }
    catch (_) {
        sendJson(res, 400, { ok: false, error: "invalid_json", message: "Body must be JSON." });
        return;
    }
    const token = typeof payload?.token === "string" ? payload.token.trim() : "";
    if (!token) {
        sendJson(res, 400, { ok: false, error: "invalid", message: "Body must be JSON with a token." });
        return;
    }
    const check = (0, verification_1.verifyToken)(token);
    if (!check.ok) {
        const expired = check.reason === "expired";
        sendJson(res, expired ? 410 : 404, {
            ok: false,
            error: expired ? "expired" : "invalid_token",
            message: expired
                ? "That link has expired. Click the panel button in Discord for a fresh one."
                : "That link isn't valid.",
        });
        return;
    }
    if (config_1.config.guildId && check.guildId !== config_1.config.guildId) {
        sendJson(res, 404, { ok: false, error: "invalid_token", message: "That link isn't for this server." });
        return;
    }
    // The human check comes before the link is touched: a failed captcha must not
    // consume a good link, and the page can't skip it by calling this directly.
    if ((0, turnstile_1.isCaptchaRequired)()) {
        const captcha = await (0, turnstile_1.verifyTurnstile)(payload?.captchaToken, { ip });
        if (!captcha.ok) {
            console.warn(`[verify] Captcha failed for a completion from ${ip}: ${captcha.reason}` +
                `${captcha.codes ? ` (${captcha.codes.join(", ")})` : ""}`);
            sendJson(res, 403, {
                ok: false,
                error: "captcha_failed",
                message: "The human check didn't pass. Reload the page and try again.",
            });
            return;
        }
    }
    const hash = (0, verify_store_1.hashToken)(token);
    const existing = await (0, verify_store_1.readLink)(hash);
    if (!existing.ok) {
        sendJson(res, 503, {
            ok: false,
            error: existing.error,
            message: "Verification storage is unavailable right now. Please try again shortly.",
        });
        return;
    }
    if (!existing.link) {
        sendJson(res, 404, { ok: false, error: "invalid_token", message: "That link isn't valid." });
        return;
    }
    if (existing.link.used) {
        sendJson(res, 409, {
            ok: false,
            error: "already_used",
            message: "That link has already been used. Click the panel button in Discord for a fresh one.",
        });
        return;
    }
    if (existing.link.userId && existing.link.userId !== check.userId) {
        console.warn(`[verify] Link ${hash.slice(0, 12)}… is bound to ${existing.link.userId}, not ${check.userId}.`);
        sendJson(res, 409, { ok: false, error: "invalid_token", message: "That link isn't valid." });
        return;
    }
    // Consume before granting: the precondition makes a double submission fail
    // here rather than granting twice.
    const consumed = await (0, verify_store_1.consumeLink)(hash, existing.updateTime);
    if (!consumed.ok) {
        if (consumed.error === "conflict") {
            sendJson(res, 409, {
                ok: false,
                error: "already_used",
                message: "That link has already been used. Click the panel button in Discord for a fresh one.",
            });
            return;
        }
        sendJson(res, 503, {
            ok: false,
            error: consumed.error,
            message: "Verification storage is unavailable right now. Please try again shortly.",
        });
        return;
    }
    const granted = await (0, verification_1.completeVerification)(client, {
        userId: check.userId,
        guildId: check.guildId,
    });
    if (!granted.ok) {
        // Hand the link back so a role failure doesn't burn a good link.
        const released = await (0, verify_store_1.releaseLink)(hash);
        console.error(`[verify] Could not finish verification for ${check.userId}: ${granted.error}` +
            `${released.ok ? "" : ` (and the link could not be released: ${released.error})`}`);
        sendJson(res, 502, {
            ok: false,
            error: granted.error,
            message: "You passed the check, but the bot couldn't update your roles. Please try again shortly.",
        });
        return;
    }
    const recorded = await (0, verify_store_1.writeVerifiedUser)(check.userId, { guildId: check.guildId });
    if (!recorded.ok) {
        console.warn(`[verify] Verified ${check.userId} but couldn't record it (${recorded.error}).`);
    }
    console.log(`[verify] ${check.userId} verified via ${auth.method}${granted.granted ? "" : " (role already held)"}` +
        `${granted.removed ? ", Unverified removed" : ""}.`);
    sendJson(res, 200, { ok: true, verified: true });
}
