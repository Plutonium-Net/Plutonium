"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const purge_1 = require("../lib/purge");
// How often the reply is edited while the purge runs, so progress is visible
// without hammering Discord's edit rate limit.
const EDIT_GAP_MS = 1500;
function progressLine(label, stats, all) {
    const verb = all ? "Purging" : "Deleting";
    return `🧹 ${verb} ${label}… **${stats.deleted}** message(s) deleted so far` +
        `${stats.failed ? `, ${stats.failed} failed` : ""}.`;
}
function resultLine(label, result, all) {
    const head = `🧹 Purged **${result.deleted}** message(s) ${all ? `from ${label}` : `in ${label}`}`;
    const parts = [head];
    if (result.failed > 0)
        parts.push(`${result.failed} couldn't be deleted (check my permissions)`);
    if (!result.complete)
        parts.push(all ? "stopped before the channel was empty" : "the channel ran out of messages before reaching the amount");
    return `${parts.join(" — ")}.`;
}
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("purge")
        .setDescription("Delete recent messages, or every message, in this channel")
        .setDefaultMemberPermissions(discord_js_1.PermissionFlagsBits.ManageMessages)
        .addIntegerOption((option) => option
        .setName("amount")
        .setDescription("How many of the most recent messages to delete")
        .setMinValue(1)
        .setMaxValue(2000))
        .addBooleanOption((option) => option
        .setName("all")
        .setDescription("Delete every message in the channel")),
    async execute(interaction) {
        const ephemeral = { flags: discord_js_1.MessageFlags.Ephemeral };
        const guild = interaction.guild;
        if (!guild) {
            await interaction.reply({ content: "This only works inside a server: there is nothing to purge in a DM.", ...ephemeral });
            return;
        }
        const amount = interaction.options.getInteger("amount") ?? undefined;
        const all = interaction.options.getBoolean("all") ?? false;
        if (all && amount != null) {
            await interaction.reply({ content: "Pick one: set an **amount**, or **all:true** to clear the whole channel — not both.", ...ephemeral });
            return;
        }
        if (!all && amount == null) {
            await interaction.reply({ content: "Give me an **amount** of messages to delete, or set **all:true** to clear the whole channel.", ...ephemeral });
            return;
        }
        const channel = interaction.channel;
        if (!channel || typeof channel.isTextBased !== "function" || !channel.isTextBased() || typeof channel.messages?.fetch !== "function") {
            await interaction.reply({ content: "This isn't a text channel I can read messages from.", ...ephemeral });
            return;
        }
        // Resolve the invoker by id: interaction.member can be a raw API object
        // that permissionsFor() can't use. Mirrors the checks in /say.
        const invoker = guild.members.resolve(interaction.user.id) ?? (await guild.members.fetch(interaction.user.id).catch(() => null));
        const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
        const userPerms = invoker ? channel.permissionsFor(invoker) : null;
        const botPerms = me ? channel.permissionsFor(me) : null;
        if (!userPerms?.has(discord_js_1.PermissionFlagsBits.ManageMessages)) {
            await interaction.reply({ content: "You need **Manage Messages** in this channel before I'll purge it.", ...ephemeral });
            return;
        }
        if (!botPerms?.has(discord_js_1.PermissionFlagsBits.ManageMessages) ||
            !botPerms.has(discord_js_1.PermissionFlagsBits.ReadMessageHistory)) {
            await interaction.reply({ content: "I need **Manage Messages** and **Read Message History** in this channel to purge it.", ...ephemeral });
            return;
        }
        await interaction.deferReply(ephemeral);
        const label = `<#${channel.id}>`;
        console.log(`[purge] ${interaction.user.tag} started ${all ? "a full purge" : `a ${amount}-message purge`} in #${channel.name ?? channel.id}.`);
        let lastEdit = 0;
        const onProgress = async (stats) => {
            const now = Date.now();
            if (now - lastEdit < EDIT_GAP_MS)
                return;
            lastEdit = now;
            await interaction.editReply({ content: progressLine(label, stats, all) }).catch(() => { });
        };
        let result;
        try {
            result = await (0, purge_1.purgeMessages)(channel, { amount, all, onProgress });
        }
        catch (err) {
            console.error(`[purge] Failed for ${interaction.user.tag}:`, err);
            await interaction.editReply({ content: "Something went wrong purging that channel. Check the bot logs." }).catch(() => { });
            return;
        }
        if (!result.ok) {
            await interaction.editReply({ content: "That amount isn't something I can purge. Use a positive number, or **all:true**." }).catch(() => { });
            return;
        }
        console.log(`[purge] ${interaction.user.tag} purged ${result.deleted} message(s) in #${channel.name ?? channel.id}` +
            (result.failed ? ` (${result.failed} failed)` : "") + ".");
        await interaction.editReply({ content: resultLine(label, result, all) }).catch(() => { });
    },
};
exports.default = command;
