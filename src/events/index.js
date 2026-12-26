"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerEventHandlers = registerEventHandlers;
const discord_js_1 = require("discord.js");
const commands_1 = require("../commands");
const audit = require("../lib/audit-log");
const welcome_1 = require("../lib/welcome");
const announcements_1 = require("../lib/announcements");
const partner_ping_1 = require("../lib/partner-ping");
const verification_1 = require("../lib/verification");
// Every slash command in the bot is restricted to members holding this role.
// The check lives in the dispatcher rather than in each command so a new
// command cannot ship unprotected, and so the rule can be read in one place.
const COMMAND_ROLE_ID = "1561414520566714389";
function hasCommandRole(interaction) {
    // interaction.member is built from the interaction payload, so its roles are
    // current even if the member cache was stale. null means a DM, which can
    // never carry a guild role.
    return interaction.member?.roles?.cache?.has(COMMAND_ROLE_ID) === true;
}
async function denyMissingRole(interaction) {
    const content = `You need the <@&${COMMAND_ROLE_ID}> role to use Stelena's commands.`;
    if (interaction.deferred || interaction.replied)
        return;
    await interaction.reply({ content, flags: discord_js_1.MessageFlags.Ephemeral }).catch(() => { });
}
// Where the interaction happened, in the shape the audit log stores.
function contextOf(interaction) {
    return {
        actorId: interaction.user?.id ?? null,
        actorTag: interaction.user?.tag ?? null,
        guildId: interaction.guild?.id ?? null,
        guildName: interaction.guild?.name ?? null,
        channelId: interaction.channelId ?? null,
    };
}
// The options a command was called with, as one short human-readable line.
function describeOptions(interaction) {
    const parts = [];
    for (const option of interaction.options?.data ?? []) {
        if (Array.isArray(option.options))
            parts.push(`${option.name} ${option.options.map((sub) => sub.name).join(" ")}`);
        else
            parts.push(`${option.name}=${String(option.value ?? "")}`);
    }
    return parts.join(", ").slice(0, 200);
}
function errorMessage(err) {
    return err instanceof Error ? err.message : String(err);
}
function registerEventHandlers(client) {
    client.once(discord_js_1.Events.ClientReady, (c) => {
        console.log(`[bot] Ready: logged in as ${c.user?.tag ?? "unknown"}`);
        audit.logEvent({
            category: "gateway",
            action: "client.ready",
            detail: `${c.user?.tag ?? "unknown"} in ${c.guilds.cache.size} guild(s)`,
            actorId: c.user?.id ?? null,
            actorTag: c.user?.tag ?? null,
        });
    });
    // Joining or leaving a server is a bot-level event rather than an action, but
    // it changes what the rotation and avatar mirror will touch, so it is worth a
    // line in the log.
    client.on(discord_js_1.Events.GuildCreate, (guild) => {
        if (!guild)
            return;
        audit.logEvent({
            category: "gateway",
            action: "guild.join",
            detail: `Joined "${guild.name}" (${guild.memberCount} members)`,
            guildId: guild.id,
            guildName: guild.name,
        });
    });
    client.on(discord_js_1.Events.GuildDelete, (guild) => {
        if (!guild)
            return;
        audit.logEvent({
            category: "gateway",
            action: "guild.leave",
            status: "skipped",
            detail: `Removed from "${guild.name}"`,
            guildId: guild.id,
            guildName: guild.name,
        });
    });
    client.on(discord_js_1.Events.GuildMemberAdd, (member) => {
        audit.logEvent({
            category: "gateway",
            action: "member.join",
            detail: `${member.user?.tag ?? member.id} joined "${member.guild?.name ?? "unknown"}"`,
            actorId: member.id,
            actorTag: member.user?.tag ?? null,
            guildId: member.guild?.id ?? null,
            guildName: member.guild?.name ?? null,
        });
        (0, welcome_1.sendWelcome)(member).catch((err) => console.error(`[welcome] Failed to welcome ${member.user?.tag ?? member.id}:`, err));
        (0, verification_1.addUnverifiedRole)(member)
            .then((result) => {
            if (result.ok) {
                audit.logEvent({
                    category: "verify",
                    action: "unverified.granted",
                    detail: result.already ? "Already held the Unverified role" : "Gave the Unverified role",
                    actorId: member.id,
                    actorTag: member.user?.tag ?? null,
                    guildId: member.guild?.id ?? null,
                    guildName: member.guild?.name ?? null,
                });
            }
            else if (result.error !== "bot" && result.error !== "already_verified") {
                audit.logEvent({
                    category: "verify",
                    action: "unverified.granted",
                    status: "skipped",
                    detail: `Could not give Unverified (${result.error})`,
                    actorId: member.id,
                    actorTag: member.user?.tag ?? null,
                    guildId: member.guild?.id ?? null,
                    guildName: member.guild?.name ?? null,
                });
            }
        })
            .catch((err) => console.error(`[verify] Could not give Unverified to ${member.user?.tag ?? member.id}:`, err));
    });
    // Every message in the panel channel, except the panel itself, is removed.
    // This needs the GuildMessages intent but not the privileged Message
    // Content one: deleting a message only takes its id, channel and author.
    client.on(discord_js_1.Events.MessageCreate, (message) => {
        (0, verification_1.enforcePanelChannel)(message)
            .then((deleted) => {
            if (!deleted)
                return;
            audit.logEvent({
                category: "verify",
                action: "panel.message_removed",
                detail: `Removed a message from ${message.author?.tag ?? "unknown"}`,
                actorId: message.author?.id ?? null,
                actorTag: message.author?.tag ?? null,
                guildId: message.guild?.id ?? null,
                guildName: message.guild?.name ?? null,
                channelId: message.channelId,
            });
        })
            .catch((err) => console.error("[verify] Could not clear a panel-channel message:", err));
    });
    client.on(discord_js_1.Events.InteractionCreate, async (interaction) => {
        if (interaction.isAutocomplete()) {
            // Autocomplete fires on every keystroke; a gated one is the only part
            // worth recording, and even then only as a denial.
            if (!hasCommandRole(interaction)) {
                await interaction.respond([]).catch(() => { });
                return;
            }
            const command = commands_1.commands[interaction.commandName];
            if (!command?.autocomplete)
                return;
            try {
                await command.autocomplete(interaction);
            }
            catch (err) {
                console.error(`[bot] Autocomplete for /${interaction.commandName} failed:`, err);
                audit.logEvent({
                    category: "command",
                    action: `/${interaction.commandName} autocomplete`,
                    status: "error",
                    detail: errorMessage(err),
                    ...contextOf(interaction),
                });
            }
            return;
        }
        if (interaction.isButton()) {
            if (verification_1.isVerificationButton(interaction.customId)) {
                try {
                    await (0, verification_1.handleVerifyButton)(interaction);
                    audit.logEvent({
                        category: "interaction",
                        action: "button.verify",
                        detail: "Verification button pressed",
                        ...contextOf(interaction),
                    });
                }
                catch (err) {
                    console.error(`[bot] Error handling the verification button (${interaction.customId}):`, err);
                    audit.logEvent({
                        category: "interaction",
                        action: "button.verify",
                        status: "error",
                        detail: errorMessage(err),
                        ...contextOf(interaction),
                    });
                    if (!interaction.replied && !interaction.deferred) {
                        await interaction
                            .reply({ content: "Something went wrong. Please try again in a moment.", flags: discord_js_1.MessageFlags.Ephemeral })
                            .catch(() => { });
                    }
                }
                return;
            }
            const panelHandlers = [
                { is: announcements_1.isPanelButton, handle: announcements_1.handlePanelButton, action: "button.announcements", label: "Announcements" },
                { is: partner_ping_1.isPanelButton, handle: partner_ping_1.handlePanelButton, action: "button.partnerping", label: "Partner ping" },
            ];
            const panel = panelHandlers.find((entry) => entry.is(interaction.customId));
            if (!panel)
                return;
            try {
                await panel.handle(interaction);
                audit.logEvent({
                    category: "interaction",
                    action: panel.action,
                    detail: interaction.customId.endsWith(":add") ? `${panel.label} role requested` : `${panel.label} role removal requested`,
                    ...contextOf(interaction),
                });
            }
            catch (err) {
                console.error(`[bot] Error handling the ${panel.label} panel button (${interaction.customId}):`, err);
                audit.logEvent({
                    category: "interaction",
                    action: panel.action,
                    status: "error",
                    detail: errorMessage(err),
                    ...contextOf(interaction),
                });
                if (!interaction.replied && !interaction.deferred) {
                    await interaction
                        .reply({ content: "Something went wrong. Please try again in a moment.", flags: discord_js_1.MessageFlags.Ephemeral })
                        .catch(() => { });
                }
            }
            return;
        }
        if (!interaction.isChatInputCommand())
            return;
        const command = commands_1.commands[interaction.commandName];
        if (!command) {
            console.error(`[bot] No handler for /${interaction.commandName}`);
            audit.logEvent({
                category: "command",
                action: `/${interaction.commandName}`,
                status: "error",
                detail: "No handler is registered for this command",
                ...contextOf(interaction),
            });
            return;
        }
        const startedAt = Date.now();
        const options = describeOptions(interaction);
        if (!hasCommandRole(interaction)) {
            await denyMissingRole(interaction);
            audit.logEvent({
                category: "command",
                action: `/${interaction.commandName}`,
                status: "denied",
                detail: options ? `${options} — missing the command role` : "Missing the command role",
                durationMs: Date.now() - startedAt,
                ...contextOf(interaction),
            });
            return;
        }
        try {
            await command.execute(interaction);
            audit.logEvent({
                category: "command",
                action: `/${interaction.commandName}`,
                detail: options,
                durationMs: Date.now() - startedAt,
                ...contextOf(interaction),
            });
        }
        catch (err) {
            console.error(`[bot] Error in /${interaction.commandName}:`, err);
            audit.logEvent({
                category: "command",
                action: `/${interaction.commandName}`,
                status: "error",
                detail: errorMessage(err),
                durationMs: Date.now() - startedAt,
                ...contextOf(interaction),
            });
            if (interaction.deferred || interaction.replied) {
                await interaction
                    .followUp({ content: "Something went wrong running that command.", flags: discord_js_1.MessageFlags.Ephemeral })
                    .catch(() => { });
            }
            else {
                await interaction
                    .reply({ content: "Something went wrong running that command.", flags: discord_js_1.MessageFlags.Ephemeral })
                    .catch(() => { });
            }
        }
    });
    client.on(discord_js_1.Events.Error, (err) => {
        console.error("[bot] Client error:", err);
        audit.logEvent({ category: "error", action: "client.error", status: "error", detail: errorMessage(err) });
    });
    client.on(discord_js_1.Events.ShardDisconnect, (event, shardId) => {
        console.warn(`[bot] Shard ${shardId} disconnected:`, event);
        audit.logEvent({
            category: "gateway",
            action: "shard.disconnect",
            status: "error",
            detail: `Shard ${shardId} disconnected (code ${event?.code ?? "unknown"})`,
        });
    });
}
