"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const announcements_1 = require("../lib/announcements");
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("announcements")
        .setDescription("Post the announcements role panel, or give the role to everyone")
        .setDefaultMemberPermissions(discord_js_1.PermissionFlagsBits.ManageRoles)
        .addSubcommand((sub) => sub
        .setName("panel")
        .setDescription("Post the self-serve announcements role panel in the announcements channel"))
        .addSubcommand((sub) => sub
        .setName("granteveryone")
        .setDescription("Give the announcements role to every member who is missing it")
        .addBooleanOption((option) => option
        .setName("include_bots")
        .setDescription("Also give it to bots (default: humans only)"))),
    async execute(interaction) {
        const subcommand = interaction.options.getSubcommand(true);
        if (subcommand === "panel") {
            await interaction.deferReply({ flags: discord_js_1.MessageFlags.Ephemeral });
            let result;
            try {
                result = await announcements_1.postPanel(interaction.client);
            }
            catch (err) {
                console.error("[announcements] Failed to post the panel:", err);
                await interaction.editReply({ content: "Something went wrong posting the panel. Check the bot logs." });
                return;
            }
            if (!result.ok) {
                await interaction.editReply({
                    content: result.error === "not_configured"
                        ? "No announcements channel is set. Set `ANNOUNCEMENTS_CHANNEL_ID` and redeploy."
                        : "I can't post in the announcements channel. Check `ANNOUNCEMENTS_CHANNEL_ID` and that I have **Send Messages** there.",
                });
                return;
            }
            await interaction.editReply({
                content: `Posted the announcements role panel in <#${result.channel.id}>. Members can now add or remove the role from themselves there.`,
            });
            return;
        }
        const guild = interaction.guild;
        if (!guild) {
            await interaction.reply({
                content: "This only works inside a server.",
                flags: discord_js_1.MessageFlags.Ephemeral,
            });
            return;
        }
        const includeBots = interaction.options.getBoolean("include_bots") ?? false;
        await interaction.deferReply({ flags: discord_js_1.MessageFlags.Ephemeral });
        const onProgress = (done, total, added, failed) => interaction.editReply({
            content: `Granting the role… ${done}/${total} processed (${added} added, ${failed} failed).`,
        });
        let result;
        try {
            result = await announcements_1.grantRoleToEveryone(guild, { includeBots, onProgress });
        }
        catch (err) {
            console.error("[announcements] Bulk grant failed:", err);
            await interaction.editReply({ content: "Something went wrong granting the role. Check the bot logs." });
            return;
        }
        if (!result.ok) {
            await interaction.editReply({
                content: "I can't find the announcements role. Check `ANNOUNCEMENTS_ROLE_ID` and that the role still exists.",
            });
            return;
        }
        if (result.total === 0) {
            await interaction.editReply({
                content: `Everyone is already set. Every${includeBots ? "" : " human"} member already has **${result.role.name}**.`,
            });
            return;
        }
        await interaction.editReply({
            content: `Gave **${result.role.name}** to **${result.added}** member(s)` +
                (result.failed ? `, ${result.failed} failed (check the logs; usually my role sits below the announcements role)` : "") +
                `. ${result.total} needed it${includeBots ? ", bots included" : " (bots skipped)"}.`,
        });
    },
};
exports.default = command;
