"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const config_1 = require("../lib/config");
const verification_1 = require("../lib/verification");
const verify_store_1 = require("../lib/verify-store");
// What the bot itself needs to run a panel channel: post and replace the panel,
// and delete everything else that lands in it.
const REQUIRED_PERMISSIONS = [
    discord_js_1.PermissionFlagsBits.ViewChannel,
    discord_js_1.PermissionFlagsBits.SendMessages,
    discord_js_1.PermissionFlagsBits.ManageMessages,
    discord_js_1.PermissionFlagsBits.ReadMessageHistory,
];
function missingPermissions(channel, me) {
    const permissions = me ? channel.permissionsFor(me) : null;
    return REQUIRED_PERMISSIONS.filter((flag) => !permissions?.has(flag));
}
function permissionList(flags) {
    return flags
        .flatMap((flag) => new discord_js_1.PermissionsBitField(flag).toArray())
        .map((name) => `**${name.replace(/([a-z])([A-Z])/g, "$1 $2")}**`)
        .join(", ");
}
async function resolveMe(guild) {
    return guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
}
// Drops the previous panel and ping. Best effort: a message that was already
// removed is not an error worth reporting to the operator.
async function clearPanelMessages(client, state) {
    if (!state?.panelChannelId)
        return;
    await (0, verification_1.deleteMessageById)(client, state.panelChannelId, state.panelMessageId);
    if (state.pingMessageId) {
        await (0, verification_1.deleteMessageById)(client, state.panelChannelId, state.pingMessageId);
    }
}
function notConfigured() {
    return "Verification is not enabled yet. Set `VERIFY_TOKEN_SECRET`, redeploy, then run this again.";
}
async function setup(interaction) {
    const ephemeral = { flags: discord_js_1.MessageFlags.Ephemeral };
    if (!config_1.config.verifyTokenSecret) {
        await interaction.reply({ content: notConfigured(), ...ephemeral });
        return;
    }
    const channel = interaction.channel;
    if (!channel || typeof channel.send !== "function" || !channel.isTextBased?.()) {
        await interaction.reply({ content: "This isn't a text channel I can post a panel in.", ...ephemeral });
        return;
    }
    await interaction.deferReply(ephemeral);
    const guild = interaction.guild;
    const me = await resolveMe(guild);
    const missing = missingPermissions(channel, me);
    if (missing.length > 0) {
        await interaction.editReply({ content: `I need ${permissionList(missing)} in <#${channel.id}> before I can run a panel channel.` });
        return;
    }
    const previous = (await verify_store_1.readState({ fresh: true })).state;
    const moved = Boolean(previous?.panelChannelId && previous.panelChannelId !== channel.id);
    await clearPanelMessages(interaction.client, previous);
    let message;
    try {
        message = await channel.send((0, verification_1.buildPanel)());
    }
    catch (err) {
        console.error("[panelchannel] Could not post the panel:", err);
        await interaction.editReply({ content: "I couldn't post the panel there. Check my permissions and try again." });
        return;
    }
    const stored = await verify_store_1.writeState({
        panelChannelId: channel.id,
        panelMessageId: message.id,
        // The old ping went with the old panel; lastPingDate stays so today's
        // nudge isn't posted a second time.
        pingMessageId: null,
        lastPingDate: previous?.lastPingDate ?? null,
    });
    console.log(`[panelchannel] ${interaction.user.tag} set the verification panel channel to #${channel.name ?? channel.id}${moved ? " (moved)" : ""}.`);
    if (!stored.ok) {
        await interaction.editReply({
            content: `The panel is posted in <#${channel.id}>, but I couldn't save that to the database (\`${stored.error}\`), ` +
                "so messages there won't be cleaned up. Fix storage and run the command again.",
        });
        return;
    }
    await interaction.editReply({
        content: (moved
            ? `Moved the verification panel to <#${channel.id}> and removed the old one. `
            : `Posted the verification panel in <#${channel.id}>. `) +
            "Every other message posted there is deleted automatically, and unverified members get pinged once a day.",
    });
}
async function repost(interaction) {
    const ephemeral = { flags: discord_js_1.MessageFlags.Ephemeral };
    if (!config_1.config.verifyTokenSecret) {
        await interaction.reply({ content: notConfigured(), ...ephemeral });
        return;
    }
    await interaction.deferReply(ephemeral);
    const client = interaction.client;
    const state = (await verify_store_1.readState({ fresh: true })).state;
    if (!state?.panelChannelId) {
        await interaction.editReply({ content: "No verification panel channel is set yet. Run `/panelchannel setup` in the channel you want it in." });
        return;
    }
    const channel = await (0, verification_1.resolveChannel)(client, state.panelChannelId);
    if (!channel || typeof channel.send !== "function" || !channel.isTextBased?.()) {
        await interaction.editReply({ content: `I can't reach <#${state.panelChannelId}> any more. Run \`/panelchannel setup\` in the channel you want instead.` });
        return;
    }
    const me = await resolveMe(interaction.guild);
    const missing = missingPermissions(channel, me);
    if (missing.length > 0) {
        await interaction.editReply({ content: `I need ${permissionList(missing)} in <#${channel.id}> to keep running the panel there.` });
        return;
    }
    await clearPanelMessages(client, state);
    let message;
    try {
        message = await channel.send((0, verification_1.buildPanel)());
    }
    catch (err) {
        console.error("[panelchannel] Could not repost the panel:", err);
        await interaction.editReply({ content: "I couldn't post the panel again. Check my permissions and try once more." });
        return;
    }
    const stored = await verify_store_1.writeState({
        panelChannelId: channel.id,
        panelMessageId: message.id,
        pingMessageId: null,
        lastPingDate: state.lastPingDate,
    });
    console.log(`[panelchannel] ${interaction.user.tag} reposted the panel in #${channel.name ?? channel.id}.`);
    await interaction.editReply({
        content: stored.ok
            ? `Posted a fresh panel in <#${channel.id}>.`
            : `Posted a fresh panel in <#${channel.id}>, but couldn't save it (\`${stored.error}\`).`,
    });
}
async function disable(interaction) {
    const ephemeral = { flags: discord_js_1.MessageFlags.Ephemeral };
    await interaction.deferReply(ephemeral);
    const client = interaction.client;
    const state = (await verify_store_1.readState({ fresh: true })).state;
    if (!state?.panelChannelId) {
        await interaction.editReply({ content: "No verification panel channel is set, so there's nothing to disable." });
        return;
    }
    await clearPanelMessages(client, state);
    const cleared = await verify_store_1.clearState();
    console.log(`[panelchannel] ${interaction.user.tag} disabled the panel channel ${state.panelChannelId}.`);
    await interaction.editReply({
        content: cleared.ok
            ? `Removed the verification panel from <#${state.panelChannelId}> and stopped cleaning that channel.`
            : `I stopped cleaning <#${state.panelChannelId}> and removed the panel, but couldn't clear the stored state (\`${cleared.error}\`).`,
    });
}
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("panelchannel")
        .setDescription("Set up and manage the verification panel channel")
        .setDefaultMemberPermissions(discord_js_1.PermissionFlagsBits.ManageGuild)
        .addSubcommand((sub) => sub
        .setName("setup")
        .setDescription("Make this channel the verification panel channel and post the panel here"))
        .addSubcommand((sub) => sub
        .setName("repost")
        .setDescription("Delete the current panel and post a fresh one in the panel channel"))
        .addSubcommand((sub) => sub
        .setName("disable")
        .setDescription("Remove the panel and stop deleting messages in the panel channel")),
    async execute(interaction) {
        const subcommand = interaction.options.getSubcommand(true);
        if (!interaction.guild) {
            await interaction.reply({
                content: "This only works inside a server.",
                flags: discord_js_1.MessageFlags.Ephemeral,
            });
            return;
        }
        if (subcommand === "setup") {
            await setup(interaction);
            return;
        }
        if (subcommand === "repost") {
            await repost(interaction);
            return;
        }
        await disable(interaction);
    },
};
exports.default = command;
