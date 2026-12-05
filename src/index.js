"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const config_1 = require("./lib/config");
const events_1 = require("./events");
const health_1 = require("./health");
const rotation_1 = require("./lib/rotation");
const presence_1 = require("./lib/presence");
const register_1 = require("./lib/register");
const status_1 = require("./lib/status");
const verification_loop_1 = require("./lib/verification-loop");
const profile_1 = require("./lib/profile");
const theme_1 = require("./lib/theme");
const client = new discord_js_1.Client({
    intents: [
        discord_js_1.GatewayIntentBits.Guilds,
        discord_js_1.GatewayIntentBits.GuildMembers,
        discord_js_1.GatewayIntentBits.GuildPresences,
        // Needed to see messages land in the verification panel channel. Message
        // content is not: the cleanup only needs ids, channels and authors.
        discord_js_1.GatewayIntentBits.GuildMessages,
    ],
});
// /say reads message text from the REST API, and Discord strips message content
// unless the Message Content privileged intent is enabled in the Developer
// Portal. That gate applies to REST responses too, so it is not listed here (no
// message events are needed) but it must still be toggled on for /say to work.
(0, events_1.registerEventHandlers)(client);
(0, health_1.startHealthServer)(client);
(0, rotation_1.startIconRotation)(client);
(0, profile_1.startProfileSync)(client);
(0, theme_1.startThemeSync)(client, () => (0, rotation_1.rotationStatus)()?.icon);
(0, presence_1.startPresenceCounter)(client);
(0, register_1.startCommandSync)(client);
(0, status_1.startStatusMonitor)(client);
(0, verification_loop_1.startVerificationLoop)(client);
client
    .login(config_1.config.discordToken)
    .then(() => console.log("[bot] Login successful, connecting to gateway…"))
    .catch((err) => {
    console.error("[bot] Login failed:", err);
    if (err?.code === 4014 || /intent/i.test(String(err?.message ?? ""))) {
        console.error("[bot] Discord refused a privileged intent. Enable both Server Members and " +
            "Presence in the Developer Portal → Bot → Privileged Gateway Intents.");
    }
    process.exit(1);
});
