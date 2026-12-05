"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VERIFY_BUTTON_ID = void 0;
exports.isVerificationButton = isVerificationButton;
exports.buildPanel = buildPanel;
exports.mintToken = mintToken;
exports.verifyToken = verifyToken;
exports.linkFor = linkFor;
exports.getPanelChannelId = getPanelChannelId;
exports.handleVerifyButton = handleVerifyButton;
exports.completeVerification = completeVerification;
exports.addUnverifiedRole = addUnverifiedRole;
exports.grantUnverifiedToEveryone = grantUnverifiedToEveryone;
exports.shouldDeleteMessage = shouldDeleteMessage;
exports.enforcePanelChannel = enforcePanelChannel;
exports.deleteMessageById = deleteMessageById;
exports.resolveChannel = resolveChannel;
const crypto = require("node:crypto");
const discord_js_1 = require("discord.js");
const config_1 = require("./config");
const verify_store_1 = require("./verify-store");
const audit = require("./audit-log");
// Everything the captcha verification panel does: the panel itself, the signed
// single-use links, the role changes that follow a pass, and the cleanup of the
// panel channel. Storage lives in verify-store.js; transport in firestore.js.
//
// The button id is stable across restarts so a panel posted weeks ago keeps
// working after a redeploy.
const VERIFY_BUTTON_ID = "verify:start";
exports.VERIFY_BUTTON_ID = VERIFY_BUTTON_ID;
const LINK_TTL_MS = 15 * 60 * 1000;
const PANEL_COLOR = 0x5865f2;
const CONCURRENCY = 3;
const PROGRESS_EVERY = 25;
// A failed delete (usually a missing Manage Messages) must not log once per
// message in a busy channel.
const DELETE_WARN_GAP_MS = 60 * 1000;
let lastDeleteWarnAt = 0;
function isVerificationButton(customId) {
    return customId === VERIFY_BUTTON_ID;
}
function buildPanel() {
    const embed = new discord_js_1.EmbedBuilder()
        .setColor(PANEL_COLOR)
        .setTitle("🔒 Verification required")
        .setDescription("Verify your account to gain full access to this server.\n\n" +
        "Press the button below to receive a personal verification link. The link opens a short human " +
        "check, and access is granted automatically once it is passed. Each link is personal, single " +
        "use, and expires after 15 minutes. A new link may be requested at any time.\n\n" +
        "This channel is reserved for verification. Any other messages posted here are removed automatically.")
        .setFooter({ text: "Stelena" });
    const row = new discord_js_1.ActionRowBuilder().addComponents(new discord_js_1.ButtonBuilder()
        .setCustomId(VERIFY_BUTTON_ID)
        .setLabel("Verify me")
        .setEmoji("✅")
        .setStyle(discord_js_1.ButtonStyle.Primary));
    return { embeds: [embed], components: [row] };
}
// --- links ------------------------------------------------------------------
function tokenSecret() {
    return config_1.config.verifyTokenSecret;
}
// A trailing slash on the configured site would produce "//?t=", so trim it.
function siteUrl() {
    return String(config_1.config.verifySiteUrl ?? "").replace(/\/+$/, "");
}
function sign(encoded) {
    return crypto.createHmac("sha256", tokenSecret()).update(encoded).digest("base64url");
}
// The token carries the member it was issued to and when it dies, so the bot
// never has to trust anything the website sends back except the token itself.
function mintToken(userId, guildId, now = Date.now()) {
    // The payload carries whole seconds, so round the expiry down to the second:
    // callers then report exactly the moment the token really dies.
    const expiresAt = Math.floor((now + LINK_TTL_MS) / 1000) * 1000;
    const nonce = crypto.randomBytes(9).toString("hex");
    const encoded = Buffer.from([userId, guildId, Math.floor(expiresAt / 1000), nonce].join("."), "utf8").toString("base64url");
    return { token: `${encoded}.${sign(encoded)}`, expiresAt };
}
function verifyToken(token, now = Date.now()) {
    if (typeof token !== "string" || token.length < 20 || token.length > 512)
        return { ok: false, reason: "malformed" };
    const parts = token.split(".");
    if (parts.length !== 2)
        return { ok: false, reason: "malformed" };
    const [encoded, signature] = parts;
    if (!encoded || !signature)
        return { ok: false, reason: "malformed" };
    const expected = Buffer.from(sign(encoded));
    const given = Buffer.from(signature);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected))
        return { ok: false, reason: "bad_signature" };
    const fields = Buffer.from(encoded, "base64url").toString("utf8").split(".");
    if (fields.length !== 4)
        return { ok: false, reason: "malformed" };
    const [userId, guildId, expiresAtSeconds] = fields;
    if (!/^\d{5,32}$/.test(userId) || !/^\d{5,32}$/.test(guildId))
        return { ok: false, reason: "malformed" };
    const expiresAt = Number(expiresAtSeconds) * 1000;
    if (!Number.isFinite(expiresAt) || expiresAt <= 0)
        return { ok: false, reason: "malformed" };
    if (expiresAt <= now)
        return { ok: false, reason: "expired" };
    return { ok: true, userId, guildId, expiresAt };
}
function linkFor(token) {
    return `${siteUrl()}?t=${encodeURIComponent(token)}`;
}
async function getPanelChannelId() {
    const result = await verify_store_1.readState();
    return result.state?.panelChannelId ?? null;
}
// --- guild lookups ----------------------------------------------------------
async function resolveGuild(client, guildId) {
    const cached = client.guilds?.cache?.get(guildId);
    if (cached)
        return cached;
    if (typeof client.guilds?.fetch === "function") {
        try {
            return await client.guilds.fetch(guildId);
        }
        catch (_) {
            return null;
        }
    }
    return null;
}
async function resolveChannel(client, channelId) {
    const cached = client.channels?.cache?.get(channelId);
    if (cached)
        return cached;
    if (typeof client.channels?.fetch === "function") {
        try {
            return await client.channels.fetch(channelId);
        }
        catch (_) {
            return null;
        }
    }
    return null;
}
async function resolveMember(guild, userId) {
    const cached = guild.members?.resolve?.(userId);
    if (cached)
        return cached;
    if (typeof guild.members?.fetch === "function") {
        try {
            return await guild.members.fetch(userId);
        }
        catch (_) {
            return null;
        }
    }
    return null;
}
async function resolveRole(guild, roleId) {
    if (!roleId)
        return null;
    const cached = guild.roles?.cache?.get(roleId);
    if (cached)
        return cached;
    if (typeof guild.roles?.fetch === "function") {
        try {
            return await guild.roles.fetch(roleId);
        }
        catch (_) {
            return null;
        }
    }
    return null;
}
function hasRole(member, roleId) {
    return Boolean(roleId && member?.roles?.cache?.has(roleId));
}
// Best-effort removal of a previous panel or ping message. A message that is
// already gone (10008) is not a problem worth surfacing.
async function deleteMessageById(client, channelId, messageId) {
    if (!channelId || !messageId)
        return false;
    const channel = await resolveChannel(client, channelId);
    if (!channel || typeof channel.messages?.fetch !== "function")
        return false;
    try {
        const message = await channel.messages.fetch(messageId);
        await message.delete();
        return true;
    }
    catch (err) {
        const code = Number(err?.code);
        if (code !== 10008 && code !== 10003) {
            console.warn(`[verify] Couldn't delete message ${messageId} in channel ${channelId}:`, err?.message ?? err);
        }
        return false;
    }
}
// --- button -----------------------------------------------------------------
async function handleVerifyButton(interaction) {
    const ephemeral = { flags: discord_js_1.MessageFlags.Ephemeral };
    const guild = interaction.guild;
    if (!guild) {
        await interaction.reply({ content: "This only works inside the server.", ...ephemeral });
        return;
    }
    if (!tokenSecret()) {
        await interaction.reply({ content: "Verification is not enabled yet. An administrator must set `VERIFY_TOKEN_SECRET`.", ...ephemeral });
        return;
    }
    if (!siteUrl()) {
        await interaction.reply({ content: "No verification site is configured yet. An administrator must set `VERIFY_SITE_URL`.", ...ephemeral });
        return;
    }
    const member = await resolveMember(guild, interaction.user.id);
    if (!member) {
        await interaction.reply({ content: "Your member record could not be loaded. Please try again shortly.", ...ephemeral });
        return;
    }
    if (hasRole(member, config_1.config.verifyRoleId)) {
        await interaction.reply({ content: "You are already verified and have full access.", ...ephemeral });
        return;
    }
    const { token, expiresAt } = mintToken(interaction.user.id, guild.id);
    const stored = await verify_store_1.writeLink(verify_store_1.hashToken(token), {
        userId: interaction.user.id,
        guildId: guild.id,
        expiresAt,
    });
    if (!stored.ok) {
        console.error(`[verify] Could not store a link for ${interaction.user.tag}: ${stored.error}`);
        await interaction.reply({
            content: stored.error === "not_configured"
                ? "Verification storage is not configured yet. An administrator must check the bot's Firebase settings."
                : "Your link could not be created just now. Please try again shortly.",
            ...ephemeral,
        });
        return;
    }
    const url = linkFor(token);
    console.log(`[verify] Link issued to ${interaction.user.tag} in "${guild.name}", expiring at ${new Date(expiresAt).toISOString()}.`);
    audit.logEvent({
        category: "verify",
        action: "link.issued",
        detail: `Issued a verification link, expiring ${new Date(expiresAt).toISOString()}`,
        actorId: interaction.user.id,
        actorTag: interaction.user.tag,
        guildId: guild.id,
        guildName: guild.name,
        channelId: interaction.channelId ?? null,
    });
    const embed = new discord_js_1.EmbedBuilder()
        .setColor(PANEL_COLOR)
        .setTitle("Your verification link")
        .setDescription(`[Open the verification page](${url})\n\n` +
        `This link is personal to you, works once, and expires <t:${Math.floor(expiresAt / 1000)}:R>.`)
        .setFooter({ text: "Request a new link from the panel if this one expires" });
    const row = new discord_js_1.ActionRowBuilder().addComponents(new discord_js_1.ButtonBuilder()
        .setStyle(discord_js_1.ButtonStyle.Link)
        .setLabel("Open verification")
        .setEmoji("🔗")
        .setURL(url));
    await interaction.reply({ embeds: [embed], components: [row], ...ephemeral });
}
// --- roles ------------------------------------------------------------------
// Whoever passes the check hears about it directly, because nothing in the panel
// channel is about them personally. Sent in the background: plenty of people have
// direct messages closed, and that must never turn a pass into a failure.
function sendVerifiedDm(member, guildName) {
    const embed = new discord_js_1.EmbedBuilder()
        .setColor(PANEL_COLOR)
        .setTitle(`✅ You're verified in ${guildName}`)
        .setDescription("Your roles are updated and the server is unlocked. You can close the verification page.");
    member.send({ embeds: [embed] }).catch((err) => {
        console.warn(`[verify] Couldn't DM ${member.user?.tag ?? member.id} after verifying (${err?.code ?? err?.message ?? err}).`);
    });
}
// Called by the completion endpoint once the captcha is passed. Everything here
// is decided from the token's own payload, never from the caller.
async function completeVerification(client, target) {
    const guild = await resolveGuild(client, target.guildId);
    if (!guild)
        return { ok: false, error: "guild_unavailable" };
    const verifiedRole = await resolveRole(guild, config_1.config.verifyRoleId);
    if (!verifiedRole)
        return { ok: false, error: "role_missing" };
    const member = await resolveMember(guild, target.userId);
    if (!member)
        return { ok: false, error: "member_missing" };
    const unverifiedRole = await resolveRole(guild, config_1.config.unverifiedRoleId);
    let granted = false;
    let removed = false;
    try {
        if (!hasRole(member, verifiedRole.id)) {
            await member.roles.add(verifiedRole, "Captcha verification passed");
            granted = true;
        }
        if (hasRole(member, unverifiedRole?.id)) {
            await member.roles.remove(unverifiedRole, "Captcha verification passed");
            removed = true;
        }
    }
    catch (err) {
        console.error(`[verify] Could not change roles for ${member.user?.tag ?? target.userId}:`, err);
        const missingPermission = err instanceof discord_js_1.DiscordAPIError && Number(err.code) === 50013;
        audit.logEvent({
            category: "verify",
            action: "member.verified",
            status: "error",
            detail: `Could not change roles: ${missingPermission ? "missing Manage Roles" : err instanceof Error ? err.message : String(err)}`,
            actorId: target.userId,
            actorTag: member.user?.tag ?? null,
            guildId: guild.id,
            guildName: guild.name,
        });
        return { ok: false, error: missingPermission ? "missing_permissions" : "role_failed" };
    }
    sendVerifiedDm(member, guild.name ?? "the server");
    console.log(`[verify] ${member.user?.tag ?? target.userId} is verified in "${guild.name}"` +
        `${granted ? "" : " (role was already held)"}.`);
    audit.logEvent({
        category: "verify",
        action: "member.verified",
        detail: `Passed verification${granted ? " and was given the verified role" : " (role was already held)"}` +
            `${removed ? "; Unverified role removed" : ""}`,
        actorId: target.userId,
        actorTag: member.user?.tag ?? null,
        guildId: guild.id,
        guildName: guild.name,
    });
    return {
        ok: true,
        granted,
        removed,
        verifiedRoleId: verifiedRole.id,
        unverifiedRoleId: unverifiedRole?.id ?? null,
    };
}
// New members land behind the gate. A member who already holds the verified
// role is left alone, and bots are skipped.
async function addUnverifiedRole(member) {
    const roleId = config_1.config.unverifiedRoleId;
    if (!roleId || !member?.guild)
        return { ok: false, error: "not_configured" };
    if (member.user?.bot)
        return { ok: false, error: "bot" };
    if (hasRole(member, config_1.config.verifyRoleId))
        return { ok: false, error: "already_verified" };
    const role = await resolveRole(member.guild, roleId);
    if (!role)
        return { ok: false, error: "role_missing" };
    if (hasRole(member, role.id))
        return { ok: true, already: true };
    await member.roles.add(role, "New member starts unverified");
    return { ok: true, added: true };
}
// Backfills the gate for members who joined before it existed. Verified members
// are skipped so nothing pushes them back behind it.
async function grantUnverifiedToEveryone(guild, options = {}) {
    const { includeBots = false, onProgress } = options;
    const role = await resolveRole(guild, config_1.config.unverifiedRoleId);
    if (!role)
        return { ok: false, error: "role_missing" };
    await guild.members.fetch();
    const verifiedRoleId = config_1.config.verifyRoleId;
    const targets = guild.members.cache.filter((member) => {
        if (!includeBots && member.user.bot)
            return false;
        if (member.roles.cache.has(role.id))
            return false;
        if (hasRole(member, verifiedRoleId))
            return false;
        return true;
    });
    let added = 0;
    let failed = 0;
    let done = 0;
    const total = targets.size;
    const queue = [...targets.values()];
    const workers = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
        while (queue.length > 0) {
            const member = queue.shift();
            try {
                await member.roles.add(role, "Bulk Unverified role grant");
                added += 1;
            }
            catch (err) {
                failed += 1;
                console.warn(`[verify] Couldn't grant ${role.name} to ${member.user?.tag ?? member.id}:`, err?.message ?? err);
            }
            done += 1;
            if (typeof onProgress === "function" && done % PROGRESS_EVERY === 0) {
                await onProgress(done, total, added, failed).catch(() => { });
            }
        }
    });
    await Promise.all(workers);
    console.log(`[verify] Bulk Unverified grant in "${guild.name}": ${added} added, ${failed} failed, ${total} to process.`);
    return { ok: true, role, added, failed, total };
}
// --- enforcement ------------------------------------------------------------
// Pure decision, so the smoke script can check it without a Discord client.
// The panel message, bot messages, webhooks and system notices all stay.
function shouldDeleteMessage(message, state) {
    if (!state?.panelChannelId)
        return false;
    if (message?.channelId !== state.panelChannelId)
        return false;
    if (state.panelMessageId && message.id === state.panelMessageId)
        return false;
    if (message.author?.bot)
        return false;
    if (message.webhookId)
        return false;
    if (message.system)
        return false;
    return true;
}
async function enforcePanelChannel(message) {
    const result = await verify_store_1.readState();
    if (!shouldDeleteMessage(message, result.state))
        return false;
    try {
        await message.delete();
        console.log(`[verify] Cleared a message from ${message.author?.tag ?? message.author?.id ?? "unknown"} in the panel channel.`);
        return true;
    }
    catch (err) {
        const now = Date.now();
        if (now - lastDeleteWarnAt > DELETE_WARN_GAP_MS) {
            lastDeleteWarnAt = now;
            console.warn("[verify] Couldn't delete a panel-channel message:", err?.message ?? err);
        }
        return false;
    }
}
