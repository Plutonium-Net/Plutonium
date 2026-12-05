"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.startProfileSync = startProfileSync;
exports.syncBotAvatarFromGuild = syncBotAvatarFromGuild;
exports.profileGuild = profileGuild;
const fs = require("node:fs");
const path = require("node:path");
const discord_js_1 = require("discord.js");
const { config } = require("./config");
const audit = require("./audit-log");
const STATE_FILE = path.resolve(__dirname, "..", "..", ".profile-sync.json");
const FETCH_TIMEOUT_MS = 10000;
const AVATAR_SIZE = 512;
let noIconWarned = false;
function readState() {
    try {
        const parsed = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
        return typeof parsed.guildId === "string" ? { guildId: parsed.guildId, iconHash: parsed.iconHash } : undefined;
    }
    catch {
        return undefined;
    }
}
function writeState(state) {
    try {
        fs.writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
    }
    catch (err) {
        console.warn("[profile] Couldn't persist the avatar-sync state:", err);
    }
}
function profileGuild(client) {
    const configuredId = config.profileGuildId || config.iconGuildId;
    if (configuredId) {
        const guild = client.guilds.cache.get(configuredId);
        if (!guild) {
            console.warn(`[profile] ${config.profileGuildId ? "PROFILE_GUILD_ID" : "ICON_GUILD_ID"}=${configuredId} is set but I'm not in that guild; the bot avatar won't be synced.`);
        }
        return guild;
    }
    const guilds = [...client.guilds.cache.values()].sort((a, b) => a.id.localeCompare(b.id));
    if (guilds.length > 1) {
        console.warn(`[profile] I'm in ${guilds.length} guilds and no PROFILE_GUILD_ID is set; mirroring the icon of "${guilds[0].name}" (${guilds[0].id}).`);
    }
    return guilds[0];
}
async function fetchBytes(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok)
            return undefined;
        return Buffer.from(await response.arrayBuffer());
    }
    catch {
        return undefined;
    }
    finally {
        clearTimeout(timer);
    }
}
// Makes the bot's own avatar match `guild`'s icon. Returns true when it changed
// something. Skips when the recorded icon hash already matches, so a restart or
// an unrelated guild update doesn't spend an avatar change.
async function syncBotAvatarFromGuild(client, guild, options = {}) {
    if (!guild || !client.user)
        return false;
    const hash = guild.icon;
    if (!hash) {
        if (!noIconWarned) {
            noIconWarned = true;
            console.warn(`[profile] "${guild.name}" has no icon, so there is nothing to mirror onto the bot avatar.`);
        }
        return false;
    }
    const state = readState();
    if (!options.force && state?.guildId === guild.id && state.iconHash === hash)
        return false;
    const extension = String(hash).startsWith("a_") ? "gif" : "png";
    const url = guild.iconURL({ extension, size: AVATAR_SIZE });
    if (!url)
        return false;
    const bytes = await fetchBytes(url);
    if (!bytes) {
        console.warn(`[profile] Couldn't download the icon of "${guild.name}" to mirror it.`);
        return false;
    }
    try {
        await client.user.setAvatar(bytes);
        writeState({ guildId: guild.id, iconHash: hash });
        console.log(`[profile] Bot avatar now matches "${guild.name}" (${guild.id}).`);
        audit.logEvent({
            category: "profile",
            action: "avatar.synced",
            detail: `Bot avatar now mirrors the icon of "${guild.name}"`,
            guildId: guild.id,
            guildName: guild.name,
        });
        return true;
    }
    catch (err) {
        // A 429 here just means Discord throttled the change; the next icon change
        // (or restart) retries, so log and move on.
        console.error("[profile] Couldn't set the bot avatar:", err instanceof Error ? err.message : err);
        audit.logEvent({
            category: "profile",
            action: "avatar.synced",
            status: "error",
            detail: `Couldn't set the bot avatar: ${err instanceof Error ? err.message : String(err)}`,
            guildId: guild.id,
            guildName: guild.name,
        });
        return false;
    }
}
function startProfileSync(client) {
    if (!config.syncBotAvatar) {
        console.log("[profile] Bot-avatar sync is off (SYNC_BOT_AVATAR=false).");
        return;
    }
    console.log("[profile] Bot-avatar sync enabled: the bot mirrors the server icon.");
    client.once(discord_js_1.Events.ClientReady, () => {
        syncBotAvatarFromGuild(client, profileGuild(client)).catch((err) => console.error("[profile] Startup sync failed:", err));
    });
    // Rotation and /seticon both land here: a changed guild icon fires GuildUpdate.
    client.on(discord_js_1.Events.GuildUpdate, (before, after) => {
        if (before.icon === after.icon)
            return;
        const target = profileGuild(client);
        if (!target || after.id !== target.id)
            return;
        // `after` carries the new icon hash; the cache may not have caught up.
        syncBotAvatarFromGuild(client, after).catch((err) => console.error("[profile] Sync on guild update failed:", err));
    });
}
