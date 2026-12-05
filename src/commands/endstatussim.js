"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const status_1 = require("../lib/status");
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("endstatussim")
        .setDescription("Stop a /simstatus rehearsal and report the real status again")
        .setDefaultMemberPermissions(discord_js_1.PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
        const result = (0, status_1.endStatusSimulation)(interaction.client);
        if (!result.ok) {
            await interaction.reply({
                content: result.error === "monitor_off"
                    ? "The uptime monitor is off, so no rehearsal is running."
                    : "Couldn't stop the rehearsal just now.",
                flags: discord_js_1.MessageFlags.Ephemeral,
            });
            return;
        }
        if (!result.wasActive) {
            await interaction.reply({
                content: "No rehearsal is running, so there is nothing to stop. Start one with `/simstatus`.",
                flags: discord_js_1.MessageFlags.Ephemeral,
            });
            return;
        }
        await interaction.reply({
            content: `✅ Stopped the simulated **${result.label ?? result.level}** state` +
                (result.startedBy ? ` started by <@${result.startedBy}>` : "") +
                ". The API is reporting real results again.",
            flags: discord_js_1.MessageFlags.Ephemeral,
        });
    },
};
exports.default = command;
