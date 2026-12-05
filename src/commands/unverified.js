"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const config_1 = require("../lib/config");
const verification_1 = require("../lib/verification");
// Backfills the gate for members who joined before it existed, or after a
// server-wide role reset. Verified members are never pushed back behind it.
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("unverified")
        .setDescription("Manage the Unverified role")
        .setDefaultMemberPermissions(discord_js_1.PermissionFlagsBits.ManageRoles)
        .addSubcommand((sub) => sub
        .setName("grant")
        .setDescription("Give the Unverified role to every member who is missing it")
        .addBooleanOption((option) => option
        .setName("include_bots")
        .setDescription("Also give it to bots (default: humans only)"))),
    async execute(interaction) {
        const ephemeral = { flags: discord_js_1.MessageFlags.Ephemeral };
        const guild = interaction.guild;
        if (!guild) {
            await interaction.reply({ content: "This only works inside a server.", ...ephemeral });
            return;
        }
        if (!config_1.config.unverifiedRoleId) {
            await interaction.reply({ content: "No Unverified role is configured. Set `UNVERIFIED_ROLE_ID`.", ...ephemeral });
            return;
        }
        const includeBots = interaction.options.getBoolean("include_bots") ?? false;
        await interaction.deferReply(ephemeral);
        const onProgress = (done, total, added, failed) => interaction.editReply({
            content: `Giving the Unverified role… ${done}/${total} processed (${added} added, ${failed} failed).`,
        });
        let result;
        try {
            result = await (0, verification_1.grantUnverifiedToEveryone)(guild, { includeBots, onProgress });
        }
        catch (err) {
            console.error("[unverified] Bulk grant failed:", err);
            await interaction.editReply({ content: "Something went wrong granting the role. Check the bot logs." });
            return;
        }
        if (!result.ok) {
            await interaction.editReply({
                content: "I can't find the Unverified role. Check `UNVERIFIED_ROLE_ID` and that the role still exists.",
            });
            return;
        }
        if (result.total === 0) {
            await interaction.editReply({
                content: `Everyone is already set: every${includeBots ? "" : " human"} member either has **${result.role.name}** or is verified.`,
            });
            return;
        }
        await interaction.editReply({
            content: `Gave **${result.role.name}** to **${result.added}** member(s)` +
                (result.failed ? `, ${result.failed} failed (check the logs; usually my role sits below it)` : "") +
                `. ${result.total} needed it${includeBots ? ", bots included" : " (bots skipped)"}.`,
        });
    },
};
exports.default = command;
