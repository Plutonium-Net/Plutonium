"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PANEL_ADD_ID = exports.PANEL_REMOVE_ID = void 0;
exports.isPanelButton = isPanelButton;
exports.buildPanel = buildPanel;
exports.postPanel = postPanel;
exports.handlePanelButton = handlePanelButton;
exports.grantRoleToEveryone = grantRoleToEveryone;
const discord_js_1 = require("discord.js");
const config_1 = require("./config");
const audit = require("./audit-log");
// Custom ids carried by the panel buttons. They are stable across restarts so
// the panel posted earlier keeps working after a redeploy.
const PANEL_ADD_ID = "announcements:add";
const PANEL_REMOVE_ID = "announcements:remove";
exports.PANEL_ADD_ID = PANEL_ADD_ID;
exports.PANEL_REMOVE_ID = PANEL_REMOVE_ID;
const PANEL_COLOR = 0xff2d78;
const CONCURRENCY = 3;
const PROGRESS_EVERY = 25;
function isPanelButton(customId) {
    return customId === PANEL_ADD_ID || customId === PANEL_REMOVE_ID;
}
function buildPanel() {
    const embed = new discord_js_1.EmbedBuilder()
        .setColor(PANEL_COLOR)
        .setTitle("🔔 Announcements role")
        .setDescription("Want a ping whenever something important is posted here?\n\n" +
        "Use the buttons below to add or remove the announcements role from yourself. " +
        "You can change your mind as often as you like. It takes effect immediately.")
        .setFooter({ text: "Stelena" });
    const row = new discord_js_1.ActionRowBuilder().addComponents(new discord_js_1.ButtonBuilder()
        .setCustomId(PANEL_ADD_ID)
        .setLabel("Add the role")
        .setEmoji("🔔")
        .setStyle(discord_js_1.ButtonStyle.Success), new discord_js_1.ButtonBuilder()
        .setCustomId(PANEL_REMOVE_ID)
        .setLabel("Remove the role")
        .setEmoji("🔕")
        .setStyle(discord_js_1.ButtonStyle.Secondary));
    return { embeds: [embed], components: [row] };
}
async function resolveRole(guild, roleId) {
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
// Posts the panel into the configured announcements channel. The caller is
// expected to be a slash command that has already deferred its reply.
async function postPanel(client) {
    const channelId = config_1.config.announcementsChannelId;
    if (!channelId)
        return { ok: false, error: "not_configured" };
    let channel = client.channels?.cache?.get(channelId) ?? null;
    if (!channel && typeof client.channels?.fetch === "function") {
        channel = await client.channels.fetch(channelId).catch(() => null);
    }
    if (!channel || typeof channel.send !== "function" || !channel.isTextBased?.()) {
        return { ok: false, error: "channel_unavailable" };
    }
    const message = await channel.send(buildPanel());
    console.log(`[announcements] Panel posted in #${channel.name ?? channel.id} (${message.id})`);
    audit.logEvent({
        category: "announcements",
        action: "panel.posted",
        detail: `Posted the announcements panel in #${channel.name ?? channel.id}`,
        guildId: channel.guild?.id ?? null,
        guildName: channel.guild?.name ?? null,
        channelId: channel.id,
    });
    return { ok: true, channel, message };
}
function explainRoleError(err, role) {
    if (err instanceof discord_js_1.DiscordAPIError && Number(err.code) === 50013) {
        return `I can't manage **${role.name}**: I need the **Manage Roles** permission, and my highest role must sit above it in the role list.`;
    }
    return "Something went wrong changing your roles. Please try again in a moment.";
}
// Handles a click on one of the two panel buttons. `interaction.customId`
// decides whether this is an add or a remove.
async function handlePanelButton(interaction) {
    const adding = interaction.customId === PANEL_ADD_ID;
    const ephemeral = { flags: discord_js_1.MessageFlags.Ephemeral };
    const guild = interaction.guild;
    if (!guild) {
        await interaction.reply({ content: "This only works inside the server.", ...ephemeral });
        return;
    }
    const roleId = config_1.config.announcementsRoleId;
    if (!roleId) {
        await interaction.reply({ content: "The announcements role isn't configured yet.", ...ephemeral });
        return;
    }
    const role = await resolveRole(guild, roleId);
    if (!role) {
        console.error(`[announcements] Role ${roleId} not found in "${guild.name}"`);
        await interaction.reply({ content: "I can't find the announcements role anymore. Ask an admin to re-create it.", ...ephemeral });
        return;
    }
    let member = interaction.member;
    if (!member || !member.roles || !member.roles.cache) {
        member = await guild.members.fetch(interaction.user.id).catch(() => null);
    }
    if (!member) {
        await interaction.reply({ content: "I couldn't load your member record. Please try again in a moment.", ...ephemeral });
        return;
    }
    const hasRole = member.roles.cache.has(role.id);
    if (adding && hasRole) {
        await interaction.reply({ content: `You already have **${role.name}**, so you're all set.`, ...ephemeral });
        return;
    }
    if (!adding && !hasRole) {
        await interaction.reply({ content: `You don't have **${role.name}**, so there's nothing to remove.`, ...ephemeral });
        return;
    }
    try {
        if (adding) {
            await member.roles.add(role, "Self-serve announcements panel");
            console.log(`[announcements] ${interaction.user.tag} added ${role.name} in "${guild.name}"`);
            audit.logEvent({
                category: "announcements",
                action: "role.added",
                detail: `Gave themselves ${role.name}`,
                actorId: interaction.user.id,
                actorTag: interaction.user.tag,
                guildId: guild.id,
                guildName: guild.name,
                channelId: interaction.channelId ?? null,
            });
            await interaction.reply({ content: `🔔 Done. You now have **${role.name}** and will be pinged for announcements.`, ...ephemeral });
        }
        else {
            await member.roles.remove(role, "Self-serve announcements panel");
            console.log(`[announcements] ${interaction.user.tag} removed ${role.name} in "${guild.name}"`);
            audit.logEvent({
                category: "announcements",
                action: "role.removed",
                detail: `Removed ${role.name} from themselves`,
                actorId: interaction.user.id,
                actorTag: interaction.user.tag,
                guildId: guild.id,
                guildName: guild.name,
                channelId: interaction.channelId ?? null,
            });
            await interaction.reply({ content: `🔕 Done. **${role.name}** was removed.`, ...ephemeral });
        }
    }
    catch (err) {
        console.error(`[announcements] Couldn't change roles for ${interaction.user.tag}:`, err);
        await interaction.reply({ content: explainRoleError(err, role), ...ephemeral });
    }
}
// Adds the role to every member who is missing it. Bots are skipped unless the
// caller opts in. `onProgress(done, total, added, failed)` is awaited every few
// members so a long-running command can keep its interaction alive.
async function grantRoleToEveryone(guild, options = {}) {
    const { includeBots = false, onProgress } = options;
    const role = await resolveRole(guild, config_1.config.announcementsRoleId);
    if (!role)
        return { ok: false, error: "role_missing" };
    await guild.members.fetch();
    const targets = guild.members.cache.filter((member) => {
        if (!includeBots && member.user.bot)
            return false;
        return !member.roles.cache.has(role.id);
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
                await member.roles.add(role, "Bulk announcements role grant");
                added += 1;
            }
            catch (err) {
                failed += 1;
                console.warn(`[announcements] Couldn't grant ${role.name} to ${member.user?.tag ?? member.id}:`, err?.message ?? err);
            }
            done += 1;
            if (typeof onProgress === "function" && done % PROGRESS_EVERY === 0) {
                await onProgress(done, total, added, failed).catch(() => { });
            }
        }
    });
    await Promise.all(workers);
    console.log(`[announcements] Bulk grant in "${guild.name}": ${added} added, ${failed} failed, ${total} to process.`);
    audit.logEvent({
        category: "announcements",
        action: "role.bulk_grant",
        status: failed > 0 ? "error" : "ok",
        detail: `${added} added, ${failed} failed of ${total} member(s)`,
        guildId: guild.id,
        guildName: guild.name,
    });
    return { ok: true, role, added, failed, total };
}
