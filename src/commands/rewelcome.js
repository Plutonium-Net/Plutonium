"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const rewelcome_1 = require("../lib/rewelcome");
function formatEntries(entries) {
    const shown = entries.slice(0, 25);
    const lines = shown.map((entry, index) => {
        const when = `<t:${Math.floor(entry.createdAt / 1000)}:f>`;
        const who = entry.userId ? `<@${entry.userId}>` : "unknown user";
        const number = entry.memberNumber ? ` (#${entry.memberNumber})` : "";
        return `${index + 1}. ${when} — ${who}${number}`;
    });
    if (entries.length > shown.length) {
        lines.push(`… and ${entries.length - shown.length} more (all of them are in the bot logs).`);
    }
    return lines.join("\n");
}
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("rewelcome")
        .setDescription("Replace old welcome messages with the new card, in their original order")
        .setDefaultMemberPermissions(discord_js_1.PermissionFlagsBits.ManageGuild)
        .addIntegerOption((option) => option
        .setName("limit")
        .setDescription("How many recent messages to scan (default 100, max 200)")
        .setMinValue(1)
        .setMaxValue(200))
        .addBooleanOption((option) => option
        .setName("confirm")
        .setDescription("Actually delete the old messages and repost. Without it, this is a dry run"))
        .addBooleanOption((option) => option
        .setName("purge")
        .setDescription("Delete every message in the channel first, not just the old welcomes (needs Manage Messages)")),
    async execute(interaction) {
        await interaction.deferReply({ flags: discord_js_1.MessageFlags.Ephemeral });
        const limit = interaction.options.getInteger("limit") ?? undefined;
        const confirm = interaction.options.getBoolean("confirm") ?? false;
        const purge = interaction.options.getBoolean("purge") ?? false;
        let result;
        try {
            result = await (0, rewelcome_1.runRewelcome)(interaction.client, { limit, confirm, purge });
        }
        catch (err) {
            console.error("[rewelcome] Failed:", err);
            await interaction.editReply({ content: "Something went wrong rewriting the welcome messages. Check the bot logs." });
            return;
        }
        if (!result.ok) {
            await interaction.editReply({ content: "I couldn't find the welcome channel. Check `WELCOME_CHANNEL_ID`." });
            return;
        }
        if (result.entries.length === 0) {
            await interaction.editReply({
                content: `No old welcome messages found in the last ${limit ?? 100} scanned messages.`,
            });
            return;
        }
        const list = formatEntries(result.entries);
        if (!result.applied) {
            await interaction.editReply({
                content: `Found **${result.entries.length}** old welcome message(s), oldest first:\n${list}\n\n` +
                    "That was a dry run. Run `/rewelcome confirm:true` to delete them and post a card for each, in this order" +
                    (purge ? " (with `purge:true` it deletes every message in the channel first)." : "."),
            });
            return;
        }
        const removed = result.purged
            ? `purged ${result.deleted} message(s) from the channel`
            : `deleted ${result.deleted} old message(s)`;
        await interaction.editReply({
            content: `Rewrote **${result.rendered}** welcome(s) in order — ${removed}` +
                (result.complete ? "" : ", stopped early (a pass made no progress — check **Manage Messages** and the logs)") +
                (result.failed ? `, ${result.failed} failed` : "") +
                (result.skipped ? `, skipped ${result.skipped} (a user I could no longer fetch)` : "") +
                `.\n${list}`,
        });
    },
};
exports.default = command;
