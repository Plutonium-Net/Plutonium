"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SAY_COLOR = void 0;
exports.parseMessageLink = parseMessageLink;
exports.buildSayEmbed = buildSayEmbed;
exports.buildSayText = buildSayText;
exports.performSay = performSay;
const discord_js_1 = require("discord.js");
// Every /say repost uses the same colour: #fff.
const SAY_COLOR = 0xffffff;
exports.SAY_COLOR = SAY_COLOR;
// Discord's embed description cap, so a very long message can't fail the send.
const MAX_DESCRIPTION = 4096;
// Plain-text messages hold far fewer characters than an embed description.
const MAX_CONTENT = 2000;
// NOTE: reading a message's text/files here goes through the REST API, and
// Discord strips content, embeds and attachments from message objects unless
// the app has the MESSAGE_CONTENT privileged intent enabled (Developer Portal →
// Bot → Privileged Gateway Intents). Without it every fetch looks like an
// empty message, which is why say.js reports "empty" and not "not found".
// A copied message link: https://discord.com/channels/<guild>/<channel>/<message>.
// canary./ptb. hosts and the /channels/@me/... links the desktop app copies from
// DMs are accepted too. A bare message id is handled as "this channel".
const MESSAGE_LINK = /^https?:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/channels\/(?:@me|\d{15,20})\/(\d{15,20})\/(\d{15,20})\/?$/;
const SNOWFLAKE = /^\d{15,20}$/;
// Discord often leaves an attachment's content_type unset, so the file name is
// the only way to tell a picture from a document.
const IMAGE_NAME = /\.(png|jpe?g|gif|webp|avif|bmp|tiff?)$/i;
function isImage(attachment) {
    return (attachment.contentType ?? "").startsWith("image/") || IMAGE_NAME.test(attachment.name ?? "");
}
// Accepts a copied message link, or a bare message id for the current channel.
function parseMessageLink(input) {
    const raw = String(input ?? "").trim();
    const link = MESSAGE_LINK.exec(raw);
    if (link) {
        return { channelId: link[1], messageId: link[2] };
    }
    if (SNOWFLAKE.test(raw)) {
        return { channelId: null, messageId: raw };
    }
    return null;
}
// The reposted embed: the text as the description, the first picture as the
// image, and any other files kept as links so nothing is silently dropped.
function buildSayEmbed(message) {
    const content = typeof message.content === "string" ? message.content.trim() : "";
    const attachments = [...message.attachments.values()];
    const image = attachments.find(isImage);
    const files = attachments.filter((attachment) => attachment !== image);
    const sections = [];
    if (content) {
        sections.push(content);
    }
    if (files.length > 0) {
        sections.push(files.map((file) => `📎 [${file.name}](${file.url})`).join("\n"));
    }
    if (sections.length === 0 && !image) {
        return null;
    }
    const description = sections.join("\n\n").slice(0, MAX_DESCRIPTION);
    const embed = new discord_js_1.EmbedBuilder().setColor(SAY_COLOR);
    if (description) {
        embed.setDescription(description);
    }
    if (image) {
        embed.setImage(image.url);
    }
    return embed;
}
// The plain-text repost (noembed): the message's own text, with every file kept
// as a link so nothing is lost. Returns null when there is nothing to post.
function buildSayText(message) {
    const content = typeof message.content === "string" ? message.content.trim() : "";
    const attachments = [...message.attachments.values()];
    const sections = [];
    if (content) {
        sections.push(content);
    }
    if (attachments.length > 0) {
        sections.push(attachments.map((file) => `📎 [${file.name}](${file.url})`).join("\n"));
    }
    if (sections.length === 0) {
        return null;
    }
    return sections.join("\n\n").slice(0, MAX_CONTENT);
}
// Resolves the target message, deletes it, then reposts it in the same channel —
// as a #fff embed, or as plain text when `noembed` is set. Returns a plain
// result so the command can explain any failure.
async function performSay(options) {
    const { client, guild, memberId, fallbackChannel, channelId, messageId, noembed } = options;
    let channel = fallbackChannel;
    if (channelId && channelId !== fallbackChannel?.id) {
        channel = await client.channels.fetch(channelId).catch(() => null);
    }
    if (!channel || !channel.isTextBased() || channel.guildId !== guild.id) {
        return { ok: false, reason: "channel" };
    }
    const target = await channel.messages.fetch(messageId).catch(() => null);
    if (!target) {
        return { ok: false, reason: "message" };
    }
    // The invoker must be able to manage the channel they are reposting from,
    // so /say can't be used to delete messages somewhere they have no business.
    // Resolve them by id: interaction.member can be a raw API object, which
    // guild.members.resolve() turns into null and permissionsFor() can't use.
    if (memberId) {
        const invoker = guild.members.resolve(memberId) ?? (await guild.members.fetch(memberId).catch(() => null));
        if (invoker && !channel.permissionsFor(invoker)?.has(discord_js_1.PermissionFlagsBits.ManageMessages)) {
            return { ok: false, reason: "user-permission" };
        }
    }
    const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
    const botPermissions = me ? channel.permissionsFor(me) : null;
    if (!botPermissions?.has(discord_js_1.PermissionFlagsBits.ManageMessages)) {
        return { ok: false, reason: "bot-delete" };
    }
    if (!botPermissions.has(discord_js_1.PermissionFlagsBits.SendMessages)) {
        return { ok: false, reason: "bot-send" };
    }
    let payload;
    if (noembed) {
        const text = buildSayText(target);
        if (!text) {
            return { ok: false, reason: "empty" };
        }
        payload = { content: text, allowedMentions: { parse: [] } };
    }
    else {
        const embed = buildSayEmbed(target);
        if (!embed) {
            return { ok: false, reason: "empty" };
        }
        payload = { embeds: [embed], allowedMentions: { parse: [] } };
    }
    await target.delete();
    const sent = await channel.send(payload);
    return { ok: true, channel, deleted: target, sent, noembed: Boolean(noembed) };
}
