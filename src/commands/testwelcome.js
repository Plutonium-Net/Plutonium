"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const welcome_1 = require("../lib/welcome");
const welcome_card_1 = require("../lib/welcome-card");
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("testwelcome")
        .setDescription("Preview the welcome card a new member would get, for yourself")
        .setDefaultMemberPermissions(discord_js_1.PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
        const member = interaction.member;
        if (!member || !interaction.guild) {
            await interaction.reply({
                content: "This only works inside a server: a DM has no welcome card to show.",
                flags: discord_js_1.MessageFlags.Ephemeral,
            });
            return;
        }
        await interaction.deferReply({ flags: discord_js_1.MessageFlags.Ephemeral });
        const message = await (0, welcome_1.buildWelcomeMessage)(member);
        const hasCard = Boolean(message.files?.length);
        const note = hasCard
            ? "Here's the welcome card a new member would get."
            : (0, welcome_card_1.hasWelcomeBackground)()
                ? "Cards are off (`WELCOME_CARD=false`), so this is the text fallback."
                : "No welcome card yet: drop a background image in `assets/welcome/` (or set `WELCOME_CARD_BACKGROUND`) and redeploy. This is the text fallback.";
        await interaction.editReply({ ...message, content: note });
    },
};
exports.default = command;
