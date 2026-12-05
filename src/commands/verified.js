"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const verify_store_1 = require("../lib/verify-store");
// The roster of members who have passed the captcha check. It reads the
// verification records, not the role, so it answers "who earned access here"
// rather than "who holds the role right now" - the two can differ when a role
// is granted or removed by hand.
const PAGE_SIZE = 25;
const EMBED_COLOR = 0x5865f2;
const NOT_CONFIGURED = "Verification storage is not configured yet. An administrator must check the bot's Firebase settings.";
function storageFailure(error) {
    if (error === "not_configured")
        return NOT_CONFIGURED;
    console.error(`[verified] Could not read the roster: ${error}`);
    return "I couldn't read the verified list just now. Try again shortly.";
}
// Discord shows a mention from the id alone, so a member who left the server
// still renders as their old username instead of breaking the page.
function entryLine(user) {
    if (!user.verifiedAt)
        return `<@${user.userId}>`;
    return `<@${user.userId}> · verified <t:${Math.floor(user.verifiedAt / 1000)}:R>`;
}
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("verified")
        .setDescription("List the members who have passed verification")
        .setDefaultMemberPermissions(discord_js_1.PermissionFlagsBits.ManageGuild)
        .addIntegerOption((option) => option
        .setName("page")
        .setDescription(`Page of the roster to show (${PAGE_SIZE} per page, default: 1)`)
        .setMinValue(1)),
    async execute(interaction) {
        const ephemeral = { flags: discord_js_1.MessageFlags.Ephemeral };
        const guild = interaction.guild;
        if (!guild) {
            await interaction.reply({ content: "This only works inside a server.", ...ephemeral });
            return;
        }
        await interaction.deferReply(ephemeral);
        const result = await verify_store_1.listVerifiedUsers({ guildId: guild.id });
        if (!result.ok) {
            await interaction.editReply({ content: storageFailure(result.error) });
            return;
        }
        if (result.users.length === 0) {
            await interaction.editReply({
                content: "No one has verified in this server yet. Once someone passes the check they show up here.",
            });
            return;
        }
        const pages = Math.ceil(result.users.length / PAGE_SIZE);
        const requested = interaction.options.getInteger("page") ?? 1;
        // A page past the end lands on the last one instead of an error: the
        // roster shrinks underneath an operator who is clicking through it.
        const page = Math.min(Math.max(requested, 1), pages);
        const shown = result.users.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
        const footer = `Page ${page}/${pages} · ${result.users.length} verified` +
            (result.truncated ? " · older records not scanned" : "");
        const embed = new discord_js_1.EmbedBuilder()
            .setColor(EMBED_COLOR)
            .setTitle("✅ Verified members")
            .setDescription(shown.map(entryLine).join("\n"))
            .setFooter({ text: footer });
        await interaction.editReply({ embeds: [embed] });
    },
};
exports.default = command;
