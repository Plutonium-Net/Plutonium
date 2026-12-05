"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.clientIp = clientIp;
exports.handleFeedbackRequest = handleFeedbackRequest;
const config_1 = require("./config");
const feedback_types_1 = require("./feedback-types");
const verify_1 = require("./verify");
const CHANNEL_TYPE_GUILD_FORUM = 15;
// Volume is deliberately not capped any more: a per-IP limit refused members who
// share a connection with anyone else who had just submitted, which is the
// normal case on a shared network. What is left is a size cap, because an
// unbounded body is the one thing an open intake could use to hurt the bot.
const MAX_BYTES = 48 * 1024;
function clientIp(req) {
    const forwarded = req.headers["x-forwarded-for"];
    const chain = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    if (typeof chain === "string" && chain.trim()) {
        const first = chain.split(",")[0].trim();
        if (first)
            return first;
    }
    const real = req.headers["x-real-ip"];
    if (typeof real === "string" && real.trim())
        return real.trim();
    return req.socket?.remoteAddress ?? "unknown";
}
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
    const match = /^Bearer\s+(.+)$/i.exec(value.trim());
    return match ? match[1].trim() : null;
}
async function resolveChannel(client, channelId) {
    const cached = client.channels?.cache?.get(channelId);
    if (cached)
        return cached;
    if (typeof client.channels?.fetch === "function") {
        try {
            return await client.channels.fetch(channelId);
        }
        catch (err) {
            console.error(`[feedback] Could not fetch channel ${channelId}:`, err?.message ?? err);
            return null;
        }
    }
    return null;
}
async function deliver(client, submission, embed, reference, identity) {
    if (!config_1.config.feedbackChannelId) {
        return { ok: false, error: "not_configured" };
    }
    const channel = await resolveChannel(client, config_1.config.feedbackChannelId);
    if (!channel) {
        return { ok: false, error: "channel_unavailable" };
    }
    const name = (0, feedback_types_1.threadName)(submission);
    const allowedMentions = config_1.config.feedbackPingRoleId
        ? { parse: [], roles: [config_1.config.feedbackPingRoleId] }
        : { parse: [] };
    const content = config_1.config.feedbackPingRoleId ? `<@&${config_1.config.feedbackPingRoleId}>` : undefined;
    const files = [{
        attachment: Buffer.from((0, feedback_types_1.renderReportText)(submission, identity, reference), "utf8"),
        name: `${reference}.txt`,
    }];
    try {
        if (channel.type === CHANNEL_TYPE_GUILD_FORUM && typeof channel.threads?.create === "function") {
            const thread = await channel.threads.create({
                name,
                message: { content, embeds: [embed], files, allowedMentions },
            });
            return { ok: true, threadUrl: thread?.url ?? null };
        }
        if (typeof channel.send !== "function") {
            return { ok: false, error: "channel_not_sendable" };
        }
        const message = await channel.send({ content, embeds: [embed], files, allowedMentions });
        let threadUrl = null;
        if (typeof message?.startThread === "function") {
            try {
                const thread = await message.startThread({ name });
                threadUrl = thread?.url ?? null;
            }
            catch (err) {
                console.warn(`[feedback] ${reference}: message posted but the thread failed:`, err?.message ?? err);
            }
        }
        return { ok: true, threadUrl };
    }
    catch (err) {
        console.error(`[feedback] ${reference}: delivery failed:`, err);
        return { ok: false, error: "delivery_failed" };
    }
}
async function handleFeedbackRequest(req, res, client) {
    const ip = clientIp(req);
    let raw;
    try {
        raw = await readBody(req, MAX_BYTES);
    }
    catch (err) {
        if (err?.code === "too_large") {
            sendJson(res, 413, { ok: false, error: "too_large", message: "That submission is too big. Link to large files instead of pasting them." });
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
    const token = bearerToken(req);
    const identity = token
        ? await (0, verify_1.verifyFirebaseToken)(token)
        : { verified: false, reason: "absent" };
    if (token && !identity.verified) {
        console.warn(`[feedback] Ignoring an unverifiable token from ${ip}: ${identity.reason}`);
    }
    const result = (0, feedback_types_1.normalizeSubmission)(payload, { identityVerified: identity.verified === true });
    if (!result.ok) {
        if (result.spam) {
            console.warn(`[feedback] Honeypot filled by ${ip}, dropped.`);
            sendJson(res, 200, { ok: true, reference: (0, feedback_types_1.makeReference)(), delivered: false });
            return;
        }
        sendJson(res, 422, { ok: false, error: "invalid", message: "Some fields need attention.", fields: result.errors });
        return;
    }
    const submission = result.value;
    const reference = (0, feedback_types_1.makeReference)();
    const context = {
        verified: identity.verified === true,
        uid: identity.uid ?? null,
        email: identity.email ?? null,
        displayName: identity.displayName ?? null,
        ip,
        userAgent: Array.isArray(req.headers["user-agent"]) ? req.headers["user-agent"][0] : req.headers["user-agent"] ?? null,
        origin: typeof req.headers.origin === "string" ? req.headers.origin : null,
        receivedAt: new Date().toISOString(),
    };
    const embed = (0, feedback_types_1.buildEmbed)(submission, context, reference);
    const delivery = await deliver(client, submission, embed, reference, context);
    if (!delivery.ok) {
        console.error(`[feedback] ${reference}: ${delivery.error}`);
        sendJson(res, 502, {
            ok: false,
            error: delivery.error,
            message: delivery.error === "not_configured"
                ? "Feedback is not wired up on the bot yet; set FEEDBACK_CHANNEL_ID."
                : "We could not file that just now. Please try again shortly.",
        });
        return;
    }
    console.log(`[feedback] ${reference}: ${submission.type} from ${context.verified ? `account ${context.uid}` : `guest ${ip}`} (${submission.summary})`);
    sendJson(res, 200, {
        ok: true,
        reference,
        delivered: true,
        threadUrl: delivery.threadUrl ?? null,
        attributedTo: context.verified ? context.email ?? context.uid : null,
    });
}
