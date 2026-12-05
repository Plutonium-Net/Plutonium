"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.rotationStatus = rotationStatus;
exports.markRotated = markRotated;
exports.applyIcon = applyIcon;
exports.rotateIfNeeded = rotateIfNeeded;
exports.startIconRotation = startIconRotation;
exports.checkRotationOnDemand = checkRotationOnDemand;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const discord_js_1 = require("discord.js");
const config_1 = require("./config");
const icons_1 = require("./icons");
const theme_1 = require("./theme");
const audit = require("./audit-log");
const STATE_FILE = path.resolve(__dirname, "..", "..", ".icon-rotation.json");
const CHECK_INTERVAL_MS = 60 * 60 * 1000;
function readState() {
    try {
        const parsed = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
        return typeof parsed.day === "string" && typeof parsed.icon === "string"
            ? { day: parsed.day, icon: parsed.icon }
            : undefined;
    }
    catch {
        return undefined;
    }
}
function rotationStatus() {
    return readState();
}
function markRotated(iconName) {
    writeState({ day: (0, icons_1.dayKey)(), icon: iconName });
}
function writeState(state) {
    try {
        fs.writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
    }
    catch (err) {
        console.warn("[icons] Couldn't persist the rotation state:", err);
    }
}
function targetGuilds(client) {
    const configured = config_1.config.iconGuildId
        ? client.guilds.cache.get(config_1.config.iconGuildId)
        : undefined;
    if (config_1.config.iconGuildId && !configured) {
        console.warn(`[icons] ICON_GUILD_ID=${config_1.config.iconGuildId} is set but I'm not in that guild, skipping rotation.`);
        return [];
    }
    const candidates = configured ? [configured] : [...client.guilds.cache.values()];
    return candidates.filter((guild) => guild.members.me?.permissions.has(discord_js_1.PermissionFlagsBits.ManageGuild) !== false);
}
async function applyIcon(guild, icon) {
    await guild.setIcon((0, icons_1.readIcon)(icon));
    console.log(`[icons] "${icon.name}" is now the icon of "${guild.name}" (${guild.id})`);
    audit.logEvent({
        category: "icons",
        action: "icon.rotated",
        detail: `Set the server icon to "${icon.name}"`,
        guildId: guild.id,
        guildName: guild.name,
    });
    await (0, theme_1.syncThemeRole)(guild, icon.name);
}
async function rotateIfNeeded(client, trigger) {
    if (!config_1.config.rotateIcons)
        return;
    const day = (0, icons_1.dayKey)();
    const state = readState();
    if (state?.day === day)
        return;
    const icon = (0, icons_1.pickForDay)(day);
    if (!icon)
        return;
    const guilds = targetGuilds(client);
    if (guilds.length === 0)
        return;
    let applied = 0;
    for (const guild of guilds) {
        try {
            await applyIcon(guild, icon);
            applied += 1;
        }
        catch (err) {
            console.error(`[icons] Couldn't set the icon for "${guild.name}" (${guild.id}):`, err);
            audit.logEvent({
                category: "icons",
                action: "icon.rotated",
                status: "error",
                detail: `Couldn't set the icon: ${err instanceof Error ? err.message : String(err)}`,
                guildId: guild.id,
                guildName: guild.name,
            });
        }
    }
    if (applied > 0) {
        writeState({ day, icon: icon.name });
        console.log(`[icons] Daily rotation (${trigger}) picked "${icon.name}" for ${applied} guild(s).`);
    }
}
function startIconRotation(client) {
    if (!config_1.config.rotateIcons) {
        console.log("[icons] Daily rotation is off (ROTATE_ICONS=false): /seticon still works.");
        return;
    }
    console.log(`[icons] Daily rotation enabled: ${(0, icons_1.listIcons)().length} icon(s) in the pool.`);
    const check = (trigger) => {
        rotateIfNeeded(client, trigger).catch((err) => console.error("[icons] Rotation check failed:", err));
    };
    client.once(discord_js_1.Events.ClientReady, () => check("startup"));
    setInterval(() => check("timer"), CHECK_INTERVAL_MS).unref();
}
function checkRotationOnDemand(client) {
    rotateIfNeeded(client, "health-check").catch((err) => console.error("[icons] Rotation check failed:", err));
}
