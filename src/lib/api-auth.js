"use strict";
/**
 * Key check for the machine-readable status endpoint. Free of project imports
 * so it can be exercised on its own.
 */
const crypto = require("node:crypto");

/** Constant-time comparison, so a wrong key cannot be guessed by timing. */
function apiKeyMatches(expected, provided) {
    if (!expected) return false;
    const a = Buffer.from(String(provided ?? ""));
    const b = Buffer.from(String(expected));
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
}

/** x-api-key first, then "Authorization: Bearer", then ?key= for quick curl checks. */
function providedKey(headers, url) {
    const direct = headers ? headers["x-api-key"] : undefined;
    if (typeof direct === "string" && direct.trim()) return direct.trim();
    const auth = headers ? headers.authorization : undefined;
    if (typeof auth === "string") {
        const match = /^bearer\s+(.+)$/i.exec(auth.trim());
        if (match) return match[1].trim();
    }
    if (url && url.searchParams) {
        const fromQuery = url.searchParams.get("key");
        if (fromQuery) return String(fromQuery).trim();
    }
    return "";
}

module.exports = { apiKeyMatches, providedKey };
