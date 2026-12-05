"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ONLINE_INTERVAL_MS = void 0;
exports.countOnline = countOnline;
exports.onlineSnapshot = onlineSnapshot;
exports.startPresenceCounter = startPresenceCounter;
const discord_js_1 = require("discord.js");
const audit = require("./audit-log");
exports.ONLINE_INTERVAL_MS = 30_000;
const ONLINE_STATUSES = new Set(["online", "idle", "dnd"]);
let latest;
function countOnline(client) {
    const seen = new Set();
    const perGuild = [];
    for (const guild of client.guilds.cache.values()) {
        let online = 0;
        for (const [userId, presence] of guild.presences.cache) {
            if (!ONLINE_STATUSES.has(presence.status))
                continue;
            online += 1;
            seen.add(userId);
        }
        perGuild.push({
            id: guild.id,
            name: guild.name,
            online,
            members: guild.memberCount,
        });
    }
    perGuild.sort((a, b) => b.online - a.online);
    return {
        online: seen.size,
        guilds: client.guilds.cache.size,
        updatedAt: new Date().toISOString(),
        perGuild,
    };
}
function onlineSnapshot(client) {
    if (!latest || Date.now() - Date.parse(latest.updatedAt) >= exports.ONLINE_INTERVAL_MS) {
        latest = countOnline(client);
    }
    return latest;
}
function startPresenceCounter(client) {
    const tick = () => {
        if (!client.isReady())
            return;
        latest = countOnline(client);
        audit.logEvent({
            category: "presence",
            action: "presence.tick",
            detail: `${latest.online} online across ${latest.guilds} guild(s)`,
        });
    };
    client.once(discord_js_1.Events.ClientReady, () => {
        tick();
        console.log(`[presence] Counting online members every ${exports.ONLINE_INTERVAL_MS / 1000}s: ` +
            `${latest?.online ?? 0} online now. Live at GET /online.`);
    });
    setInterval(tick, exports.ONLINE_INTERVAL_MS).unref();
}
