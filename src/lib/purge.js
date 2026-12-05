"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.purgeMessages = purgeMessages;
exports.TWO_WEEKS_MS = void 0;
// Discord's bulk delete endpoint only accepts messages younger than two weeks.
const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;
exports.TWO_WEEKS_MS = TWO_WEEKS_MS;
// Discord returns at most 100 messages per page, and bulk delete takes at most 100.
const PAGE_SIZE = 100;
// A safety stop so a channel with a huge backlog can't run the command forever.
const MAX_PASSES = 1000;
// Spacing between single deletes so older messages don't trip the rate limit.
const DELETE_GAP_MS = 250;
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function warn(...args) {
    console.warn("[purge]", ...args);
}
// Deletes messages one at a time (used for anything older than two weeks).
async function deleteOneByOne(messages) {
    let deleted = 0;
    let failed = 0;
    for (const message of messages) {
        try {
            await message.delete();
            deleted += 1;
        }
        catch (err) {
            failed += 1;
            warn(`Couldn't delete ${message.id}:`, err instanceof Error ? err.message : err);
        }
        await sleep(DELETE_GAP_MS);
    }
    return { deleted, failed };
}
// Splits a page into recent and older messages, bulk-deleting the recent ones
// and removing the rest one at a time.
async function deletePage(channel, messages) {
    const now = Date.now();
    const recent = [];
    const old = [];
    for (const message of messages) {
        if (now - message.createdTimestamp < TWO_WEEKS_MS)
            recent.push(message);
        else
            old.push(message);
    }
    let deleted = 0;
    let failed = 0;
    if (recent.length >= 2 && typeof channel.bulkDelete === "function") {
        try {
            const removed = await channel.bulkDelete(recent, false);
            deleted += removed.size;
            failed += recent.length - removed.size;
        }
        catch (err) {
            warn("Bulk delete failed, deleting one at a time instead:", err instanceof Error ? err.message : err);
            const fallback = await deleteOneByOne(recent);
            deleted += fallback.deleted;
            failed += fallback.failed;
        }
    }
    else if (recent.length > 0) {
        const single = await deleteOneByOne(recent);
        deleted += single.deleted;
        failed += single.failed;
    }
    if (old.length > 0) {
        const older = await deleteOneByOne(old);
        deleted += older.deleted;
        failed += older.failed;
    }
    return { deleted, failed };
}
// Deletes `amount` of the most recent messages, or every message when `all` is
// set. `onProgress({ deleted, failed, scanned, pass })` fires after each page so
// the caller can show a live count. Nothing here touches the interaction.
async function purgeMessages(channel, options = {}) {
    const unlimited = options.all === true;
    const amount = Math.trunc(Number(options.amount));
    if (!unlimited && (!Number.isFinite(amount) || amount <= 0)) {
        return { ok: false, error: "amount" };
    }
    const { onProgress } = options;
    let deleted = 0;
    let failed = 0;
    let scanned = 0;
    let passes = 0;
    let complete = true;
    let before;
    let remaining = unlimited ? Infinity : amount;
    while (remaining > 0 && passes < MAX_PASSES) {
        const limit = unlimited ? PAGE_SIZE : Math.min(PAGE_SIZE, remaining);
        const batch = await channel.messages.fetch({ limit, ...(before ? { before } : {}) });
        if (batch.size === 0)
            break;
        passes += 1;
        const page = [...batch.values()];
        scanned += page.length;
        const targets = unlimited ? page : page.slice(0, remaining);
        const result = await deletePage(channel, targets);
        deleted += result.deleted;
        failed += result.failed;
        if (!unlimited)
            remaining -= targets.length;
        before = batch.last().id;
        if (typeof onProgress === "function") {
            await onProgress({ deleted, failed, scanned, pass: passes });
        }
        // Fewer messages than a full page means the start of the channel.
        if (batch.size < PAGE_SIZE && (unlimited || remaining > 0))
            break;
        // A page that deleted nothing means we're stuck (usually permissions).
        if (result.deleted === 0) {
            complete = false;
            break;
        }
    }
    if (passes >= MAX_PASSES)
        complete = false;
    return { ok: true, deleted, failed, scanned, passes, complete };
}
