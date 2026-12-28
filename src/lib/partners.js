"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getPartners = getPartners;
exports.loadPartners = loadPartners;
const config_1 = require("./config");
const discord_js_1 = require("discord.js");

// Partners come from one forum channel: every post (thread) in the forum is one
// partner ad. The channel id is PARTNERS_FORUM_CHANNEL_ID. The starter message
// of the thread is the ad text, and its links are lifted out the same way the
// website used to lift them from its markdown files.

const URL_RE = /https?:\/\/[^\s<>()]+/gi;
const BARE_DISCORD_RE = /(?:discord\.gg|discord(?:app)?\.com\/invite)\/[A-Za-z0-9-]+/i;
const INVITE_CODE_RE = /(?:discord\.gg|discord(?:app)?\.com\/invite)\/([A-Za-z0-9-]+)/i;
const ARCHIVE_PAGE = 100;
const MAX_ARCHIVE_PAGES = 10;
const FETCH_BATCH = 5;

// Live invite details for one partner server: name, icon and member counts.
// The bot reads these with its own token and Discord's REST rate limiter, so
// the website gets the counts for every partner in the same answer.
function inviteCode(href) {
    if (!href)
        return null;
    return href.match(INVITE_CODE_RE)?.[1] ?? null;
}

function toInvite(data, code) {
    const guild = data?.guild;
    const icon = guild?.id && guild.icon
        ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.${guild.icon.startsWith("a_") ? "gif" : "png"}?size=160`
        : null;
    return {
        code,
        name: guild?.name ?? null,
        icon,
        members: typeof data?.approximate_member_count === "number" ? data.approximate_member_count : null,
        online: typeof data?.approximate_presence_count === "number" ? data.approximate_presence_count : null,
    };
}

async function loadInvite(client, href) {
    const code = inviteCode(href);
    if (!code)
        return null;
    try {
        const data = await client.rest.get(discord_js_1.Routes.invite(code), {
            query: new URLSearchParams({ with_counts: "true" }),
        });
        return toInvite(data, code);
    }
    catch (err) {
        console.warn(`[partners] Could not read invite ${code}:`, err?.message ?? err);
        return null;
    }
}

function linksFrom(text) {
    const links = [];
    let discord = null;
    const seen = new Set();
    for (const match of text.matchAll(URL_RE)) {
        // Markdown emphasis next to a URL (`**https://...**`) is not part of it.
        const href = match[0].replace(/[.,;:!?*_~`]+$/, "");
        if (BARE_DISCORD_RE.test(href)) {
            if (!discord)
                discord = href;
        }
        else {
            const key = href.replace(/\/+$/, "");
            if (!seen.has(key)) {
                seen.add(key);
                links.push(href);
            }
        }
    }
    if (!discord) {
        const bare = text.match(BARE_DISCORD_RE);
        if (bare)
            discord = `https://${bare[0]}`;
    }
    return { discord, links };
}

// The starter message as Markdown: the text, then any embed title/description/
// fields, then image attachments. Discord uses the same Markdown the website
// renders, so the text is passed through as is.
function messageMarkdown(message) {
    if (!message)
        return "";
    const parts = [];
    const content = (message.content ?? "").trim();
    if (content) {
        parts.push(content);
    }
    else {
        // Link-preview embeds are noise when there is text. With no text they
        // are the ad, so use what they carry.
        for (const embed of message.embeds ?? []) {
            if (embed.title?.trim())
                parts.push(`## ${embed.title.trim()}`);
            if (embed.description?.trim())
                parts.push(embed.description.trim());
            for (const field of embed.fields ?? []) {
                if (field.name?.trim())
                    parts.push(`**${field.name.trim()}**`);
                if (field.value?.trim())
                    parts.push(field.value.trim());
            }
            if (embed.url)
                parts.push(embed.url);
        }
    }
    for (const attachment of message.attachments?.values?.() ?? []) {
        if (String(attachment.contentType ?? "").startsWith("image/")) {
            parts.push(`![${attachment.name ?? "image"}](${attachment.url})`);
        }
    }
    return parts.join("\n\n").trim();
}

function toPartner(thread, message) {
    const markdown = messageMarkdown(message);
    if (!markdown)
        return null;
    const { discord, links } = linksFrom(markdown);
    // A partner ad must have a server invite. Other forum posts (rules, guides)
    // are not partners.
    if (!discord)
        return null;
    return {
        id: thread.id,
        name: thread.name,
        markdown,
        discord,
        links,
        author: message.author?.username ?? null,
        threadUrl: thread.url ?? null,
    };
}

// Every post in the forum: active threads first, then the archived pages, so old
// ads stay on the website too.
async function listThreads(channel) {
    const threads = new Map();
    const active = await channel.threads.fetchActive();
    for (const thread of active.threads.values())
        threads.set(thread.id, thread);
    let before;
    for (let page = 0; page < MAX_ARCHIVE_PAGES; page++) {
        const fetched = await channel.threads.fetchArchived({
            limit: ARCHIVE_PAGE,
            type: "public",
            ...(before ? { before } : {}),
        });
        const list = [...fetched.threads.values()];
        for (const thread of list)
            threads.set(thread.id, thread);
        if (!fetched.hasMore || list.length === 0)
            break;
        before = list[list.length - 1].archivedTimestamp;
        if (!before)
            break;
    }
    return [...threads.values()];
}

async function loadPartners(client) {
    const channelId = config_1.config.partnersForumChannelId;
    if (!channelId)
        return { ok: false, error: "not_configured" };
    if (!client?.isReady?.())
        return { ok: false, error: "starting" };
    let channel = client.channels.cache.get(channelId);
    if (!channel) {
        channel = await client.channels.fetch(channelId).catch((err) => {
            console.error(`[partners] Could not fetch channel ${channelId}:`, err?.message ?? err);
            return null;
        });
    }
    if (!channel)
        return { ok: false, error: "channel_unavailable" };
    if (channel.type !== discord_js_1.ChannelType.GuildForum)
        return { ok: false, error: "not_forum" };
    let threads;
    try {
        threads = await listThreads(channel);
    }
    catch (err) {
        console.error("[partners] Could not list forum threads:", err?.message ?? err);
        return { ok: false, error: "list_failed" };
    }
    // One post can be left off the website: PARTNERS_EXCLUDE_THREAD_ID.
    const excludeId = config_1.config.partnersExcludeThreadId;
    const visible = excludeId ? threads.filter((thread) => thread.id !== excludeId) : threads;
    const partners = [];
    for (let index = 0; index < visible.length; index += FETCH_BATCH) {
        // A forum thread has the same id as its starter message. Read it from
        // the thread's own message list: a ForumChannel has no message manager.
        const batch = await Promise.all(visible.slice(index, index + FETCH_BATCH).map(async (thread) => {
            try {
                const message = await thread.messages.fetch(thread.id);
                return toPartner(thread, message);
            }
            catch (err) {
                console.warn(`[partners] Could not read the starter message of thread ${thread.id}:`, err?.message ?? err);
                return null;
            }
        }));
        for (const partner of batch) {
            if (partner)
                partners.push(partner);
        }
    }
    // Attach the invite details to every partner, so the member totals on the
    // website include all partners once the list has loaded.
    for (let index = 0; index < partners.length; index += FETCH_BATCH) {
        await Promise.all(partners.slice(index, index + FETCH_BATCH).map(async (partner) => {
            partner.invite = await loadInvite(client, partner.discord);
        }));
    }
    partners.sort((a, b) => a.name.localeCompare(b.name));
    return { ok: true, partners, updatedAt: new Date().toISOString() };
}

// One failed request must never leave the website without a JSON answer.
async function safeLoadPartners(client) {
    try {
        return await loadPartners(client);
    }
    catch (err) {
        console.error("[partners] Could not build the partner list:", err);
        return { ok: false, error: "read_failed" };
    }
}

// No cache: every request reads the partner forum from Discord again.
async function getPartners(client) {
    return safeLoadPartners(client);
}
