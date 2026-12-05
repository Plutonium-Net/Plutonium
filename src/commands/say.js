"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const say_1 = require("../lib/say");
function explain(reason) {
    switch (reason) {
        case "channel":
            return "I can't reach that message: the link points outside this server, or at a channel I'm not in.";
        case "message":
            return "I couldn't find that message. It may already be deleted, or the link is wrong.";
        case "user-permission":
            return "You need **Manage Messages** in that channel before I'll repost from it.";
        case "bot-delete":
            return "I don't have **Manage Messages** in that channel, so I can't delete the original.";
        case "bot-send":
            return "I don't have **Send Messages** in that channel, so I can't repost it.";
        case "empty":
            // The wording matters: without the Message Content intent, Discord
            // returns the message with empty content/attachments, which is the
            // most common reason a message that clearly has text looks "empty".
            return "I found that message, but Discord returned no text, image, or files for it. If it definitely has some, the bot is missing the **Message Content Intent** — Discord strips message content from API responses without it. Enable it in the Developer Portal → Bot → Privileged Gateway Intents, then restart the bot.";
        default:
            return "Something went wrong reposting that message. Check the bot logs.";
    }
}
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("say")
        .setDescription("Repost a message (as a #fff embed by default), deleting the original")
        .setDefaultMemberPermissions(discord_js_1.PermissionFlagsBits.ManageMessages)
        .addStringOption((option) => option
        .setName("message")
        .setDescription("Link to the message to repost (or its ID, for this channel)")
        .setRequired(true))
        .addBooleanOption((option) => option
        .setName("noembed")
        .setDescription("Post the message as plain text instead of an embed")),
    async execute(interaction) {
        const guild = interaction.guild;
        if (!guild) {
            await interaction.reply({
                content: "This only works inside a server: there is nothing to delete in a DM.",
                flags: discord_js_1.MessageFlags.Ephemeral,
            });
            return;
        }
        const parsed = (0, say_1.parseMessageLink)(interaction.options.getString("message", true));
        if (!parsed) {
            await interaction.reply({
                content: "That isn't a message link or ID. Right-click the message → **Copy Message Link** and paste that, or paste just the message ID for this channel.",
                flags: discord_js_1.MessageFlags.Ephemeral,
            });
            return;
        }
        const noembed = interaction.options.getBoolean("noembed") ?? false;
        await interaction.deferReply({ flags: discord_js_1.MessageFlags.Ephemeral });
        const fallbackChannel = interaction.channel ?? (await interaction.client.channels.fetch(interaction.channelId).catch(() => null));
        if (!fallbackChannel) {
            await interaction.editReply({ content: explain("channel") });
            return;
        }
        let result;
        try {
            result = await (0, say_1.performSay)({
                client: interaction.client,
                guild,
                memberId: interaction.user.id,
                fallbackChannel,
                channelId: parsed.channelId,
                messageId: parsed.messageId,
                noembed,
            });
        }
        catch (err) {
            console.error(`[say] Failed for ${interaction.user.tag}:`, err);
            await interaction.editReply({ content: explain("unknown") });
            return;
        }
        if (!result.ok) {
            console.warn(`[say] ${interaction.user.tag} couldn't repost ${parsed.messageId} (${result.reason})`);
            await interaction.editReply({ content: explain(result.reason) });
            return;
        }
        console.log(`[say] ${interaction.user.tag} reposted ${result.deleted.id} in #${result.channel.name ?? result.channel.id}` +
            ` as ${result.noembed ? "plain text" : "an embed"}`);
        // The command leaves no trace: the repost is the only thing that stays.
        await interaction.deleteReply().catch((err) => {
            console.warn("[say] Couldn't remove the confirmation reply:", err);
        });
    },
};
exports.default = command;
