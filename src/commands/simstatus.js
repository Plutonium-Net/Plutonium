"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const status_1 = require("../lib/status");
const ERROR_MESSAGES = {
    monitor_off: "The uptime monitor is off, so there is nothing to rehearse. Set `STATUS_MONITOR=true` and redeploy.",
    no_targets: "The monitor has no target list yet, so there is nothing to rehearse. `GET /status` will say which list it last tried to load.",
    unknown_state: "That is not one of the states I can rehearse.",
};
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("simstatus")
        .setDescription("Rehearse the status page: fake a state for one minute, then revert")
        .setDefaultMemberPermissions(discord_js_1.PermissionFlagsBits.ManageGuild)
        .addStringOption((option) => option
        .setName("state")
        .setDescription("What the status channel should pretend to show")
        .setRequired(true)
        .addChoices({ name: "Fully operational (green)", value: "operational" }, { name: "Partially operational (orange)", value: "partial" }, { name: "Down (red)", value: "down" })),
    async execute(interaction) {
        const state = interaction.options.getString("state", true);
        const result = (0, status_1.startStatusSimulation)(interaction.client, state, interaction.user.id);
        if (!result.ok) {
            await interaction.reply({
                content: ERROR_MESSAGES[result.error] ?? "Couldn't start that rehearsal.",
                flags: discord_js_1.MessageFlags.Ephemeral,
            });
            return;
        }
        const endsAt = Math.floor(result.endsAt / 1000);
        await interaction.reply({
            content: `🧪 Rehearsing **${result.label}** for ${result.seconds} seconds.\n` +
                `\`GET /status\` now reports ${result.simulatedDown} of ${result.totals.total} checks down, ` +
                `each one flagged as simulated, for anything reading the API.\n` +
                `Real numbers right now: **${result.real.up} up, ${result.real.down} down** of ${result.real.total}. ` +
                `It reverts <t:${endsAt}:R>, or run \`/endstatussim\` to stop it early.`,
            flags: discord_js_1.MessageFlags.Ephemeral,
        });
    },
};
exports.default = command;
