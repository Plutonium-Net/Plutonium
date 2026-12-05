"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.collectOldWelcomes = collectOldWelcomes;
exports.runRewelcome = runRewelcome;
const { config } = require("./config");
const { buildWelcomeMessage } = require("./welcome");
// The old welcome was an embed whose title began with this.
const OLD_TITLE_PREFIX = "✦ Welcome to";
const SCAN_PAGE = 100;
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 200;
const SEND_GAP_MS = 300;
// Discord's bulk delete only handles messages younger than two weeks.
const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;
// A safety stop so a huge channel can't run the command forever.
const PURGE_MAX_MESSAGES = 2000;
function log(...args) {
    console.log("[rewelcome]", ...args);
}
function warn(...args) {
    console.warn("[rewelcome]", ...args);
}
function fail(...args) {
    console.error("[rewelcome]", ...args);
}
function seconds(ms) {
    return `${(ms / 1000).toFixed(1)}s`;
}
function kb(bytes) {
    if (!Number.isFinite(bytes))
        return "unknown size";
    return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}
function pct(done, total) {
    return total > 0 ? ` ${Math.round((done / total) * 100)}%` : "";
}
// A progress line like: "3/12 (25%) — <@42>"
function progress(done, total, label) {
    return `  [${done}/${total}]${pct(done, total)} ${label}`;
}
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function clampLimit(value) {
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0)
        return DEFAULT_LIMIT;
    return Math.min(MAX_LIMIT, Math.trunc(number));
}
function oldEmbed(message) {
    return (message.embeds ?? []).find((embed) => String(embed.title ?? "").startsWith(OLD_TITLE_PREFIX));
}
function userIdFromEmbed(embed) {
    const text = [embed.description, ...(embed.fields ?? []).map((field) => `${field.name} ${field.value}`)].join(" ");
    const mention = text.match(/<@!?(\d+)>/);
    return mention ? mention[1] : undefined;
}
function memberNumberFromEmbed(embed) {
    const fields = embed.fields ?? [];
    const server = fields.find((field) => (field.name ?? "").trim().toLowerCase() === "server") ?? fields[0];
    const match = String(server?.value ?? "").match(/#(\d+)/);
    return match ? Number(match[1]) : undefined;
}
async function collectOldWelcomes(channel, client, limit) {
    const found = [];
    const botId = client.user?.id;
    let before;
    let page = 0;
    const startedAt = Date.now();
    log(`Scanning up to ${limit} recent message(s) in #${channel.name ?? channel.id} for old welcomes…`);
    while (found.length < limit) {
        const want = Math.min(SCAN_PAGE, limit - found.length);
        const batch = await channel.messages.fetch({ limit: want, ...(before ? { before } : {}) });
        page += 1;
        if (batch.size === 0) {
            log(`  page ${page}: no more messages.`);
            break;
        }
        for (const message of batch.values()) {
            if (message.author?.id !== botId)
                continue;
            const embed = oldEmbed(message);
            if (!embed)
                continue;
            found.push({
                messageId: message.id,
                createdAt: message.createdTimestamp,
                userId: userIdFromEmbed(embed),
                memberNumber: memberNumberFromEmbed(embed),
            });
        }
        log(`  page ${page}: read ${batch.size} message(s); ${found.length} welcome(s) found so far.`);
        before = batch.last().id;
        if (batch.size < want) {
            log(`  page ${page}: reached the start of the channel.`);
            break;
        }
    }
    // Oldest first: that is the order the replacements are posted in.
    found.sort((a, b) => a.createdAt - b.createdAt);
    log(`Scan complete in ${seconds(Date.now() - startedAt)}: ${found.length} old welcome message(s), oldest first.`);
    if (found.length > 0) {
        const first = new Date(found[0].createdAt).toISOString().slice(0, 10);
        const last = new Date(found[found.length - 1].createdAt).toISOString().slice(0, 10);
        log(`  date range: ${first} → ${last}`);
    }
    return found;
}
async function resolveChannel(client, id) {
    try {
        const channel = await client.channels.fetch(id);
        return channel ?? undefined;
    }
    catch {
        return undefined;
    }
}
// Deletes every message in the channel, recent ones in bulk and older ones one
// at a time. Stops if a pass makes no progress (usually a permissions problem).
async function purgeChannel(channel) {
    let deleted = 0;
    let failed = 0;
    let pass = 0;
    for (let guard = 0; guard < 500; guard += 1) {
        const batch = await channel.messages.fetch({ limit: 100 });
        pass += 1;
        if (batch.size === 0) {
            log(`  purge pass ${pass}: channel is empty.`);
            return { deleted, failed, complete: true };
        }
        const all = [...batch.values()];
        const now = Date.now();
        const recent = all.filter((message) => now - message.createdTimestamp < TWO_WEEKS_MS);
        const old = all.filter((message) => now - message.createdTimestamp >= TWO_WEEKS_MS);
        let deletedHere = 0;
        if (recent.length > 0) {
            try {
                const removed = await channel.bulkDelete(recent, true);
                deletedHere += removed.size;
                log(`  purge pass ${pass}: bulk-deleted ${removed.size}/${recent.length} recent message(s).`);
            }
            catch (err) {
                warn(`  purge pass ${pass}: bulk delete failed (${err instanceof Error ? err.message : err}); deleting one at a time.`);
                let step = 0;
                for (const message of recent) {
                    step += 1;
                    try {
                        await message.delete();
                        deletedHere += 1;
                        log(`    ${progress(step, recent.length, `deleted ${message.id}`)}`);
                    }
                    catch (err2) {
                        failed += 1;
                        warn(`    ${progress(step, recent.length, `failed ${message.id}: ${err2 instanceof Error ? err2.message : err2}`)}`);
                    }
                    await sleep(SEND_GAP_MS);
                }
            }
        }
        let step = 0;
        for (const message of old) {
            step += 1;
            try {
                await message.delete();
                deletedHere += 1;
                log(`  purge pass ${pass}: older ${progress(step, old.length, `deleted ${message.id}`).trimStart()}`);
            }
            catch (err) {
                failed += 1;
                warn(`  purge pass ${pass}: older ${progress(step, old.length, `failed ${message.id}: ${err instanceof Error ? err.message : err}`).trimStart()}`);
            }
            await sleep(SEND_GAP_MS);
        }
        deleted += deletedHere;
        log(`  purge pass ${pass}: removed ${deletedHere}, total deleted ${deleted}` +
            (failed ? `, ${failed} failed` : "") + ".");
        if (deletedHere === 0)
            return { deleted, failed, complete: false };
        if (deleted >= PURGE_MAX_MESSAGES)
            return { deleted, failed, complete: false };
    }
    return { deleted, failed, complete: false };
}
function describe(entry, index) {
    const when = new Date(entry.createdAt).toISOString();
    const who = entry.userId ? `<@${entry.userId}>` : "unknown user";
    const number = entry.memberNumber ? ` (#${entry.memberNumber})` : "";
    return `${index + 1}. ${when} ${who}${number} msg=${entry.messageId}`;
}
async function runRewelcome(client, options = {}) {
    const startedAt = Date.now();
    const channel = await resolveChannel(client, options.channelId ?? config.welcomeChannelId);
    if (!channel?.isTextBased?.()) {
        fail("Couldn't find a usable welcome channel; check WELCOME_CHANNEL_ID.");
        return { ok: false, error: "channel" };
    }
    const limit = clampLimit(options.limit);
    log(`Run started — channel #${channel.name ?? channel.id}, limit ${limit}` +
        `, mode ${options.confirm ? "confirm" : "dry run"}${options.purge ? " + purge" : ""}.`);
    const entries = await collectOldWelcomes(channel, client, limit);
    log(`Old welcome messages found (${entries.length}), oldest first:`);
    entries.forEach((entry, index) => log(`  ${describe(entry, index)}`));
    if (!options.confirm) {
        log("Dry run: nothing was deleted or posted.");
        return { ok: true, applied: false, purged: false, complete: true, entries, elapsedMs: Date.now() - startedAt };
    }
    let deleted = 0;
    let failed = 0;
    let complete = true;
    if (options.purge) {
        log("Purging the channel before reposting…");
        const purged = await purgeChannel(channel);
        deleted = purged.deleted;
        failed = purged.failed;
        complete = purged.complete;
        log(`Purge finished: ${deleted} message(s) deleted` +
            (failed ? `, ${failed} failed` : "") +
            (complete ? "; the channel is empty." : "; stopped early."));
    }
    else {
        log(`Deleting ${entries.length} old welcome message(s)…`);
        for (let index = 0; index < entries.length; index += 1) {
            const entry = entries[index];
            try {
                const message = await channel.messages.fetch(entry.messageId);
                await message.delete();
                deleted += 1;
                log(progress(index + 1, entries.length, `deleted msg ${entry.messageId} (${entry.userId ? `<@${entry.userId}>` : "unknown user"})`));
            }
            catch (err) {
                failed += 1;
                warn(progress(index + 1, entries.length, `failed to delete msg ${entry.messageId}: ${err instanceof Error ? err.message : err}`));
            }
            await sleep(SEND_GAP_MS);
        }
    }
    log(`Posting ${entries.length} card(s) in order…`);
    let rendered = 0;
    let skipped = 0;
    for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index];
        const label = entry.userId ? `<@${entry.userId}>` : "unknown user";
        if (!entry.userId) {
            skipped += 1;
            warn(progress(index + 1, entries.length, `posting ${label} — skipped (the old embed had no member mention)`));
            continue;
        }
        const user = await client.users.fetch(entry.userId).catch(() => undefined);
        if (!user) {
            skipped += 1;
            warn(progress(index + 1, entries.length, `posting ${label} — skipped (couldn't fetch the user)`));
            continue;
        }
        const member = channel.guild?.members?.cache?.get(entry.userId);
        const actor = member ?? user;
        const payload = await buildWelcomeMessage({
            id: entry.userId,
            toString: () => `<@${entry.userId}>`,
            displayName: actor.displayName ?? user.globalName ?? user.username,
            displayAvatarURL: () => actor.displayAvatarURL({ extension: "png", size: 256 }),
            user,
            // Preserve the member number from the original embed, not today's count.
            guild: { name: channel.guild?.name, memberCount: entry.memberNumber ?? channel.guild?.memberCount },
        });
        try {
            // No content: a backfill shouldn't ping everyone again.
            await channel.send(payload);
            rendered += 1;
            const attachment = payload.files?.[0]?.attachment;
            const kind = attachment ? `card ${kb(attachment.length)}` : "text embed";
            log(progress(index + 1, entries.length, `posted ${label} (${kind})`));
        }
        catch (err) {
            warn(progress(index + 1, entries.length, `failed to post ${label}: ${err instanceof Error ? err.message : err}`));
        }
        await sleep(SEND_GAP_MS);
    }
    log(`Done in ${seconds(Date.now() - startedAt)} — deleted ${deleted} (${failed} failed), ` +
        `posted ${rendered}, skipped ${skipped} of ${entries.length}.`);
    return {
        ok: true,
        applied: true,
        purged: Boolean(options.purge),
        complete,
        entries,
        deleted,
        failed,
        rendered,
        skipped,
        elapsedMs: Date.now() - startedAt,
    };
}
