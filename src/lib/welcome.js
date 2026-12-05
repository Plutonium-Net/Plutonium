"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendWelcome = sendWelcome;
exports.buildWelcomeMessage = buildWelcomeMessage;
const discord_js_1 = require("discord.js");
const { config } = require("./config");
const audit = require("./audit-log");
const { renderWelcomeCard } = require("./welcome-card");
const { getPanelChannelId } = require("./verification");
const CARD_FILENAME = "welcome.png";
const CARD_COLOR = 0xf1c40f;
function textEmbed(member) {
    return new discord_js_1.EmbedBuilder()
        .setColor(CARD_COLOR)
        .setTitle(`✦ Welcome to ${member.guild.name}!`)
        .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
        .setDescription(`Hey ${member}, glad to have you here!\n\n` +
        "Take a look around, say hi, and make yourself at home.")
        .addFields({ name: "Getting started", value: "Try `/help` to see what I can do." }, { name: "Server", value: `You are member **#${member.guild.memberCount}**.` })
        .setFooter({ text: `Joined ${new Date().toDateString()}` })
        .setTimestamp();
}
async function buildWelcomeMessage(member) {
    const allowedMentions = { users: [member.id], parse: [] };
    if (config.welcomeCard) {
        const card = await renderWelcomeCard({
            displayName: member.displayName ?? member.user.username,
            avatarUrl: typeof member.displayAvatarURL === "function"
                ? member.displayAvatarURL({ extension: "png", size: 256 })
                : member.user.displayAvatarURL({ extension: "png", size: 256 }),
            memberNumber: member.guild?.memberCount,
        });
        if (card) {
            // The card goes out as a bare image attachment, not wrapped in an embed.
            const file = new discord_js_1.AttachmentBuilder(card, { name: CARD_FILENAME });
            return { files: [file], allowedMentions };
        }
    }
    return { embeds: [textEmbed(member)], allowedMentions };
}
// New members land behind the Unverified role, so the welcome says where to pass
// the check. With no panel channel configured yet the line is left out rather
// than mentioning a channel that may not exist.
async function welcomeContent(member) {
    const lines = [member.toString()];
    const panelChannelId = await getPanelChannelId().catch(() => null);
    if (panelChannelId) {
        lines.push(`🔒 You are unverified. Open <#${panelChannelId}> and press **Verify me** to unlock the server.`);
    }
    return lines.join("\n");
}
async function sendWelcome(member) {
    const channel = member.guild.channels.cache.get(config.welcomeChannelId);
    if (!channel?.isTextBased()) {
        console.warn(`[welcome] Channel ${config.welcomeChannelId} not found or not a text channel in "${member.guild.name}"`);
        audit.logEvent({
            category: "welcome",
            action: "welcome.sent",
            status: "skipped",
            detail: `Welcome channel ${config.welcomeChannelId} is missing or not a text channel`,
            actorId: member.id,
            actorTag: member.user?.tag ?? null,
            guildId: member.guild?.id ?? null,
            guildName: member.guild?.name ?? null,
        });
        return;
    }
    const message = await buildWelcomeMessage(member);
    await channel.send({ ...message, content: await welcomeContent(member) });
    console.log(`[welcome] Greeted ${member.user.tag} in "${member.guild.name}"${message.files?.length ? " with a card" : ""}`);
    audit.logEvent({
        category: "welcome",
        action: "welcome.sent",
        detail: `Welcomed ${member.user.tag}${message.files?.length ? " with a card" : ""}`,
        actorId: member.id,
        actorTag: member.user?.tag ?? null,
        guildId: member.guild?.id ?? null,
        guildName: member.guild?.name ?? null,
        channelId: channel.id,
    });
}
