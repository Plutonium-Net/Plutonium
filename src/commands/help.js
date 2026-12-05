"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const _1 = require(".");
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("help")
        .setDescription("List everything Stelena can do"),
    async execute(interaction) {
        const lines = Object.values(_1.commands)
            .map((cmd) => `• \`/${cmd.data.name}\`: ${cmd.data.description}`)
            .join("\n");
        await interaction.reply({
            content: `**Stelena**: commands:\n${lines}`,
            flags: discord_js_1.MessageFlags.Ephemeral,
        });
    },
};
exports.default = command;
