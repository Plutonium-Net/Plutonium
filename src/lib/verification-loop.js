"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.utcDateKey = utcDateKey;
exports.shouldPing = shouldPing;
exports.postDailyPing = postDailyPing;
exports.startVerificationLoop = startVerificationLoop;
const config_1 = require("./config");
const verify_store_1 = require("./verify-store");
const verification_1 = require("./verification");
const audit = require("./audit-log");
// Once a day the unverified members get a nudge in the panel channel. The
// schedule lives in Firestore (state.lastPingDate) so a restart mid-day can't
// post a second ping.
const CHECK_INTERVAL_MS = 60 * 1000;
function utcDateKey(date) {
    return date.toISOString().slice(0, 10);
}
// Pure decision so the smoke script can walk the hour boundary without a clock.
function shouldPing(now, lastPingDate, hourUtc) {
    const date = now instanceof Date ? now : new Date(now);
    const key = utcDateKey(date);
    if (lastPingDate === key)
        return false;
    return date.getUTCHours() >= hourUtc;
}
async function postDailyPing(client) {
    const roleId = config_1.config.unverifiedRoleId;
    if (!roleId)
        return { ok: false, error: "not_configured" };
    const state = (await verify_store_1.readState({ fresh: true })).state;
    if (!state?.panelChannelId)
        return { ok: false, error: "not_configured" };
    const channel = await verification_1.resolveChannel(client, state.panelChannelId);
    if (!channel || typeof channel.send !== "function" || !channel.isTextBased?.()) {
        return { ok: false, error: "channel_unavailable" };
    }
    // Yesterday's ping goes first so the channel only ever holds one.
    if (state.pingMessageId) {
        await verification_1.deleteMessageById(client, state.panelChannelId, state.pingMessageId);
    }
    const message = await channel.send({
        content: `<@&${roleId}> You are still unverified. Press the **Verify me** button on the panel above to complete verification and unlock the server.`,
        allowedMentions: { parse: [], roles: [roleId] },
    });
    const stored = await verify_store_1.writeState({
        lastPingDate: utcDateKey(new Date()),
        pingMessageId: message.id,
    });
    if (!stored.ok) {
        console.warn(`[verify] Pinged the Unverified role but couldn't record it (${stored.error}); it won't repeat today.`);
    }
    console.log(`[verify] Daily Unverified ping posted in #${channel.name ?? channel.id} (${message.id}).`);
    audit.logEvent({
        category: "verify",
        action: "ping.daily",
        detail: `Pinged the Unverified role in #${channel.name ?? channel.id}`,
        channelId: channel.id,
    });
    return { ok: true, message };
}
function startVerificationLoop(client) {
    if (!config_1.config.verifyTokenSecret) {
        console.warn("[verify] VERIFY_TOKEN_SECRET is not set: the verification panel and its links are disabled.");
    }
    let running = false;
    let attemptedDate = null;
    const tick = async () => {
        if (running)
            return;
        running = true;
        try {
            const state = (await verify_store_1.readState({ fresh: true })).state;
            const now = new Date();
            if (!shouldPing(now, state?.lastPingDate ?? null, config_1.config.verifyPingHourUtc))
                return;
            // Remember the attempt locally too: if Firestore can't record the
            // ping, retrying every minute would delete and repost it all day.
            attemptedDate = utcDateKey(now);
            const posted = await postDailyPing(client);
            if (!posted.ok && posted.error !== "not_configured") {
                console.warn(`[verify] Daily ping skipped (${posted.error}).`);
                audit.logEvent({
                    category: "verify",
                    action: "ping.daily",
                    status: "skipped",
                    detail: `Daily ping skipped (${posted.error})`,
                });
            }
        }
        catch (err) {
            console.error("[verify] Daily ping tick failed:", err);
        }
        finally {
            running = false;
        }
    };
    const timer = setInterval(() => {
        if (attemptedDate === utcDateKey(new Date()))
            return;
        if (!client.isReady())
            return;
        tick().catch(() => { });
    }, CHECK_INTERVAL_MS);
    if (typeof timer.unref === "function")
        timer.unref();
    console.log(`[verify] Daily Unverified ping scheduled for ${config_1.config.verifyPingHourUtc}:00 UTC.`);
    return timer;
}
