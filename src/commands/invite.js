"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const servers = require("../lib/servers");
// Invites for servers the bot is in but the caller may not be. Autocomplete is
// the only way a slash command can name a channel outside the current guild, so
// both options are completed from the bot's own cache.
const EMBED_COLOR = 0x5865f2;
function clip(value, max) {
    const text = String(value ?? "");
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
function serverChoices(guilds, query) {
    const needle = String(query ?? "").trim().toLowerCase();
    return servers
        .sortGuilds(guilds)
        .filter((guild) => !needle || guild.name.toLowerCase().includes(needle) || guild.id === needle)
        .slice(0, 25)
        .map((guild) => ({
        name: clip(`${guild.name} · ${Number(guild.memberCount ?? 0).toLocaleString("en-US")} members`, 100),
        value: guild.id,
    }));
}
function channelChoices(guild, query) {
    const needle = String(query ?? "").trim().toLowerCase();
    return servers
        .invitableChannels(guild)
        .filter((channel) => !needle || channel.name.toLowerCase().includes(needle))
        .slice(0, 25)
        .map((channel) => ({ name: clip(`#${channel.name}`, 100), value: channel.id }));
}
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("invite")
        .setDescription("Create an invite for one of the servers Stelena is in")
        .addStringOption((option) => option
        .setName("server")
        .setDescription("Which server to invite people to")
        .setRequired(true)
        .setAutocomplete(true))
        .addStringOption((option) => option
        .setName("channel")
        .setDescription("Which channel to invite to (default: the first one I can use)")
        .setAutocomplete(true)),
    async autocomplete(interaction) {
        const focused = interaction.options.getFocused(true);
        if (focused.name === "server") {
            await interaction.respond(serverChoices([...interaction.client.guilds.cache.values()], focused.value));
            return;
        }
        // The channel list belongs to the server option already chosen. Until a
        // server is picked (autocomplete sends no value for an empty option) there
        // is nothing sensible to offer.
        const guildId = interaction.options.getString("server");
        const guild = guildId ? interaction.client.guilds.cache.get(guildId) : null;
        await interaction.respond(guild ? channelChoices(guild, focused.value) : []);
    },
    async execute(interaction) {
        const ephemeral = { flags: discord_js_1.MessageFlags.Ephemeral };
        await interaction.deferReply(ephemeral);
        const guildId = interaction.options.getString("server", true);
        const channelId = interaction.options.getString("channel");
        const guild = interaction.client.guilds.cache.get(guildId) ??
            (await interaction.client.guilds.fetch(guildId).catch(() => null));
        if (!guild) {
            await interaction.editReply({
                content: "I'm not in that server any more. Run `/servers` to see the current list.",
            });
            return;
        }
        let channel = null;
        if (channelId) {
            channel = guild.channels.cache.get(channelId) ??
                (await guild.channels.fetch(channelId).catch(() => null));
            if (!channel) {
                await interaction.editReply({
                    content: "That channel isn't in that server any more. Run `/invite` again and pick another one.",
                });
                return;
            }
            if (!servers.canCreateInvite(guild, channel)) {
                await interaction.editReply({
                    content: `I can't create invites in <#${channel.id}>. I need **View Channel** and **Create Instant Invite** there.`,
                });
                return;
            }
        }
        else {
            channel = servers.invitableChannels(guild)[0] ?? null;
            if (!channel) {
                await interaction.editReply({
                    content: `I can't create invites in **${guild.name}**: I need **View Channel** and **Create Instant Invite** in one of its channels.`,
                });
                return;
            }
        }
        try {
            const invite = await channel.createInvite({
                maxAge: 0,
                maxUses: 0,
                unique: true,
                reason: `Requested with /invite by ${interaction.user.tag}`,
            });
            await interaction.editReply({
                embeds: [
                    new discord_js_1.EmbedBuilder()
                        .setColor(EMBED_COLOR)
                        .setTitle(`🔗 Invite to ${guild.name}`)
                        .setDescription(`https://discord.gg/${invite.code}`)
                        .addFields({
                        name: "Channel",
                        value: `<#${channel.id}>`,
                        inline: true,
                    }, {
                        name: "Expires",
                        value: "Never",
                        inline: true,
                    }, {
                        name: "Max uses",
                        value: "Unlimited",
                        inline: true,
                    })
                        .setFooter({ text: "Stelena" }),
                ],
            });
        }
        catch (err) {
            console.error(`[invite] Could not create an invite for "${guild.name}" (${guild.id}):`, err);
            await interaction.editReply({ content: servers.explainInviteError(err) });
        }
    },
};
exports.default = command;
