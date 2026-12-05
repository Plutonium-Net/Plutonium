"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sortGuilds = sortGuilds;
exports.canCreateInvite = canCreateInvite;
exports.invitableChannels = invitableChannels;
exports.inviteState = inviteState;
exports.describeGuild = describeGuild;
exports.explainInviteError = explainInviteError;
const discord_js_1 = require("discord.js");
// Shared by /servers and /invite. The permission question is answered here so the
// list and the invite command can never disagree about whether a server is
// invitable.
function sortGuilds(guilds) {
    return [...guilds].sort((a, b) => Number(b?.memberCount ?? 0) - Number(a?.memberCount ?? 0) ||
        String(a?.name ?? "").localeCompare(String(b?.name ?? "")));
}
function canCreateInvite(guild, channel) {
    const me = guild?.members?.me;
    if (!me || !channel)
        return false;
    if (typeof channel.createInvite !== "function" || !channel.isTextBased?.())
        return false;
    const permissions = typeof channel.permissionsFor === "function" ? channel.permissionsFor(me) : null;
    return Boolean(permissions?.has(discord_js_1.PermissionFlagsBits.CreateInstantInvite) && permissions?.has(discord_js_1.PermissionFlagsBits.ViewChannel));
}
// Every channel an invite could be made in, in the order Discord shows them.
function invitableChannels(guild) {
    const channels = [];
    for (const channel of guild?.channels?.cache?.values?.() ?? []) {
        if (canCreateInvite(guild, channel))
            channels.push(channel);
    }
    return channels.sort((a, b) => Number(a?.rawPosition ?? 0) - Number(b?.rawPosition ?? 0));
}
// "yes" / "no" are answers about the bot's permissions in that server;
// "unknown" means Discord has not sent the member or channel caches yet.
function inviteState(guild) {
    if (!guild?.members?.me)
        return "unknown";
    return invitableChannels(guild).length > 0 ? "yes" : "no";
}
function describeGuild(guild) {
    const members = Number(guild?.memberCount ?? 0).toLocaleString("en-US");
    const owner = guild?.ownerId ? `<@${guild.ownerId}>` : "unknown";
    const joined = guild?.joinedAt instanceof Date ? `<t:${Math.floor(guild.joinedAt.getTime() / 1000)}:D>` : "unknown";
    return `**${guild?.name ?? "unknown"}** (\`${guild?.id ?? "unknown"}\`)\n` +
        `${members} members · owner ${owner} · invites: ${inviteState(guild)} · joined ${joined}`;
}
function explainInviteError(err) {
    if (err instanceof discord_js_1.DiscordAPIError) {
        if (Number(err.code) === 50013) {
            return "I don't have **Create Instant Invite** in that server, so I can't make one. Give my role that permission and try again.";
        }
        if (Number(err.code) === 50001) {
            return "I can't see a channel to invite people to in that server.";
        }
        if (Number(err.code) === 10003) {
            return "That channel no longer exists. Run `/invite` again and pick another one.";
        }
        if (Number(err.code) === 50035) {
            return "Discord refused the invite request. Try a different channel.";
        }
    }
    return `I couldn't create an invite: ${err instanceof Error ? err.message : String(err)}`;
}
