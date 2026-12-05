"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isCaptchaRequired = isCaptchaRequired;
exports.verifyTurnstile = verifyTurnstile;
const config_1 = require("./config");
// Cloudflare Turnstile is the human check in front of verification. The secret
// stays here, never in the page: a static site can't be trusted to decide
// whether a captcha passed, so the bot verifies the token itself and refuses to
// grant anything without it. Without a secret the check is skipped, which keeps
// local development and the existing links working.
const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const MAX_TOKEN_LENGTH = 2048;
function isCaptchaRequired() {
    return Boolean(config_1.config.turnstileSecret);
}
// A Turnstile token can be checked once and expires after five minutes, so each
// attempt on the site needs a fresh one.
async function verifyTurnstile(token, options = {}) {
    if (!isCaptchaRequired())
        return { ok: false, reason: "not_configured" };
    if (typeof token !== "string" || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
        return { ok: false, reason: "missing_token" };
    }
    const body = new URLSearchParams({ secret: config_1.config.turnstileSecret, response: token });
    if (options.ip)
        body.set("remoteip", options.ip);
    let res;
    try {
        res = await fetch(SITEVERIFY_URL, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: body.toString(),
            cache: "no-store",
        });
    }
    catch (err) {
        console.warn("[turnstile] siteverify request failed:", err?.message ?? err);
        return { ok: false, reason: "unreachable" };
    }
    let payload = null;
    try {
        payload = await res.json();
    }
    catch (_) {
        payload = null;
    }
    const codes = payload?.["error-codes"] ?? null;
    if (!res.ok)
        return { ok: false, reason: `http_${res.status}`, codes };
    if (payload?.success !== true)
        return { ok: false, reason: "rejected", codes };
    return { ok: true, hostname: payload.hostname ?? null };
}
