"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
// Destructive and deliberately unconfirmed: the id is the confirmation. Two
// guards remain, both cheap: the id has to look like a snowflake, and the server
// the command runs in is refused so the reply always has somewhere to land and a
// mistyped id cannot eject the server the operator is standing in.
const SNOWFLAKE = /^\d{15,20}$/;
function normalize(raw) {
    // Copy Server ID gives plain digits, but pasted ids pick up backticks and
    // stray whitespace from chat clients.
    return String(raw ?? "").replace(/[\s`]/g, "");
}
function explain(err) {
    const code = Number(err?.code);
    if (code === 10004) {
        return "I'm not in a server with that id.";
    }
    if (code === 50001) {
        return "Discord says I don't have access to that server, so I couldn't leave it.";
    }
    return `I couldn't leave that server: ${err instanceof Error ? err.message : String(err)}`;
}
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("leave")
        .setDescription("Make Stelena leave a server, by its server id")
        .addStringOption((option) => option
        .setName("server")
        .setDescription("The server (guild) id to leave")
        .setRequired(true)),
    async execute(interaction) {
        const ephemeral = { flags: discord_js_1.MessageFlags.Ephemeral };
        const guildId = normalize(interaction.options.getString("server", true));
        if (!SNOWFLAKE.test(guildId)) {
            await interaction.reply({
                content: "That doesn't look like a server id. Copy the numeric id (15-20 digits) with Discord's **Copy Server ID**, then run the command again.",
                ...ephemeral,
            });
            return;
        }
        if (guildId === interaction.guildId) {
            await interaction.reply({
                content: "That's this server. Run `/leave` from a different server if you really want me to leave this one.",
                ...ephemeral,
            });
            return;
        }
        await interaction.deferReply(ephemeral);
        const guild = interaction.client.guilds.cache.get(guildId) ??
            (await interaction.client.guilds.fetch(guildId).catch(() => null));
        if (!guild) {
            await interaction.editReply({ content: "I'm not in a server with that id. Run `/servers` to see the current list." });
            return;
        }
        const name = guild.name;
        try {
            await guild.leave();
            console.log(`[leave] ${interaction.user.tag} made the bot leave "${name}" (${guildId})`);
            await interaction.editReply({ content: `Left **${name}** (\`${guildId}\`).` });
        }
        catch (err) {
            console.error(`[leave] Could not leave "${name}" (${guildId}):`, err);
            await interaction.editReply({ content: explain(err) });
        }
    },
};
exports.default = command;
