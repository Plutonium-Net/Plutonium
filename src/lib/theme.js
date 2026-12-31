"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.themeColor = themeColor;
exports.syncThemeRole = syncThemeRole;
exports.startThemeSync = startThemeSync;
const discord_js_1 = require("discord.js");
const { config } = require("./config");
const audit = require("./audit-log");
// One colour preset per icon/theme. The icon's name (minus a leading "logo-")
// is the key, so this is the file name in server_icons/ without the extension.
// Edit these to taste.
const THEME_COLORS = {
    "celestial-verdigris": 0x88d1fb,
    "catppuccin-mocha": 0xb4befe,
    "smoked-apricot": 0xff9a4d,
    "dusk-periwinkle": 0xffffff,
    "sanguine-obsidian": 0xa60101,
    "ube-noir": 0xc77dff,
    "verdant-eclipse": 0x4fbd97,
    "sapphire-void": 0x7aa7e8,
    "rose-quartz-noir": 0xf0a8c4,
    "amber-nocturne": 0xdcc48e,
    "argent-teal": 0x62c8d8,
};
let warnedMissingPreset = false;
let warnedPermissions = false;
function log(...args) {
    console.log("[theme]", ...args);
}
function warn(...args) {
    console.warn("[theme]", ...args);
}
function themeColor(iconName) {
    const key = String(iconName ?? "").trim().toLowerCase().replace(/^logo-/, "");
    return Object.prototype.hasOwnProperty.call(THEME_COLORS, key) ? THEME_COLORS[key] : undefined;
}
function explain(err) {
    if (err instanceof discord_js_1.DiscordAPIError && Number(err.code) === 50013) {
        return "I need **Manage Roles**, and my highest role must sit above the one I'm editing.";
    }
    return err instanceof Error ? err.message : String(err);
}
// Recolours the theme role to match `iconName`'s preset. Returns true when the
// colour actually changed. Skips silently in guilds that don't have the role.
async function syncThemeRole(guild, iconName) {
    if (!config.syncRoleColor || !config.themeRoleId)
        return false;
    if (!guild)
        return false;
    const color = themeColor(iconName);
    if (color === undefined) {
        if (!warnedMissingPreset) {
            warnedMissingPreset = true;
            warn(`No colour preset for the icon "${iconName}", so the role was left alone. Add one to THEME_COLORS in src/lib/theme.js.`);
        }
        return false;
    }
    let role = guild.roles?.cache?.get(config.themeRoleId);
    if (!role && typeof guild.roles?.fetch === "function") {
        role = await guild.roles.fetch(config.themeRoleId).catch(() => undefined);
    }
    if (!role)
        return false;
    if (role.color === color)
        return false;
    try {
        await role.setColor(color, `Theme colour for the "${iconName}" icon`);
        log(`Theme role in "${guild.name}" is now #${color.toString(16).padStart(6, "0")} (${iconName}).`);
        audit.logEvent({
            category: "theme",
            action: "theme.recoloured",
            detail: `Theme role set to #${color.toString(16).padStart(6, "0")} for "${iconName}"`,
            guildId: guild.id,
            guildName: guild.name,
        });
        return true;
    }
    catch (err) {
        if (!warnedPermissions) {
            warnedPermissions = true;
            warn(`Couldn't recolour the theme role in "${guild.name}": ${explain(err)}`);
        }
        return false;
    }
}
// On startup, bring the role in line with the icon the rotation last recorded.
// `lastIcon` is supplied by the caller so this module doesn't depend on rotation.
function startThemeSync(client, lastIcon) {
    if (!config.syncRoleColor) {
        log("Theme role sync is off (SYNC_ROLE_COLOR=false).");
        return;
    }
    if (!config.themeRoleId) {
        log("No THEME_ROLE_ID set, so there is no role to recolour.");
        return;
    }
    log(`Theme role sync enabled: role ${config.themeRoleId}, ${Object.keys(THEME_COLORS).length} colour preset(s).`);
    client.once(discord_js_1.Events.ClientReady, () => {
        const iconName = typeof lastIcon === "function" ? lastIcon() : lastIcon;
        if (!iconName) {
            log("No icon recorded yet, so the theme role keeps its current colour.");
            return;
        }
        for (const guild of client.guilds.cache.values()) {
            syncThemeRole(guild, iconName).catch((err) => warn("Sync failed:", err));
        }
    });
}
