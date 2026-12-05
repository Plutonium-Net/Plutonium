"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const servers = require("../lib/servers");
// Every server the bot is in, biggest first, with what the bot can actually do
// there. It reads only the gateway cache, so the reply is immediate.
const PAGE_SIZE = 10;
const EMBED_COLOR = 0x5865f2;
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("servers")
        .setDescription("List the servers Stelena is in")
        .addIntegerOption((option) => option
        .setName("page")
        .setDescription("Which page to show (default: 1)")
        .setMinValue(1)),
    async execute(interaction) {
        const ephemeral = { flags: discord_js_1.MessageFlags.Ephemeral };
        const guilds = servers.sortGuilds([...interaction.client.guilds.cache.values()]);
        if (guilds.length === 0) {
            await interaction.reply({ content: "I'm not in any servers.", ...ephemeral });
            return;
        }
        const pages = Math.ceil(guilds.length / PAGE_SIZE);
        const requested = interaction.options.getInteger("page") ?? 1;
        // A page past the end lands on the last one rather than erroring: the
        // list shrinks underneath an operator who is clicking through it.
        const page = Math.min(Math.max(requested, 1), pages);
        const shown = guilds.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
        const members = guilds.reduce((sum, guild) => sum + Number(guild.memberCount ?? 0), 0);
        const embed = new discord_js_1.EmbedBuilder()
            .setColor(EMBED_COLOR)
            .setTitle("🌐 Servers")
            .setDescription(shown.map(servers.describeGuild).join("\n\n"))
            .setFooter({
            text: `Page ${page}/${pages} · ${guilds.length} server(s) · ${members.toLocaleString("en-US")} members`,
        });
        await interaction.reply({ embeds: [embed], ...ephemeral });
    },
};
exports.default = command;
