"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const icons_1 = require("../lib/icons");
const rotation_1 = require("../lib/rotation");
const theme_1 = require("../lib/theme");
function poolSummary() {
    const names = (0, icons_1.listIcons)().map((icon) => `\`${icon.name}\``);
    return names.length > 0 ? names.join(", ") : "(the pool is empty)";
}
function explain(err) {
    if (err instanceof discord_js_1.DiscordAPIError) {
        if (Number(err.code) === 50013) {
            return "I don't have **Manage Server** in this server, so I can't change the icon. Give my role that permission and try again.";
        }
        if (Number(err.code) === 50035) {
            return "Discord rejected that image: it's likely too large; try a smaller, square PNG.";
        }
    }
    return err instanceof Error ? err.message : "Something went wrong changing the icon.";
}
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("seticon")
        .setDescription("Change this server's icon to one of the Stelena logos")
        .setDefaultMemberPermissions(discord_js_1.PermissionFlagsBits.ManageGuild)
        .addStringOption((option) => option
        .setName("name")
        .setDescription("Which icon to use: leave empty for today's random pick")
        .setAutocomplete(true)),
    async autocomplete(interaction) {
        const query = interaction.options.getFocused().trim().toLowerCase();
        const matches = (0, icons_1.listIcons)()
            .filter((icon) => icon.name.toLowerCase().includes(query))
            .slice(0, 25)
            .map((icon) => ({ name: icon.name, value: icon.name }));
        await interaction.respond(matches);
    },
    async execute(interaction) {
        const guild = interaction.guild;
        if (!guild) {
            await interaction.reply({
                content: "This only works inside a server: a DM has no icon to change.",
                flags: discord_js_1.MessageFlags.Ephemeral,
            });
            return;
        }
        if ((0, icons_1.listIcons)().length === 0) {
            await interaction.reply({
                content: "There are no images in `server_icons/`, so I have nothing to use. Drop PNGs in there and redeploy.",
                flags: discord_js_1.MessageFlags.Ephemeral,
            });
            return;
        }
        const requested = interaction.options.getString("name");
        const icon = requested ? (0, icons_1.findIcon)(requested) : (0, icons_1.pickForDay)((0, icons_1.dayKey)());
        if (!icon) {
            await interaction.reply({
                content: `I don't have an icon called \`${requested}\`. Available: ${poolSummary()}`,
                flags: discord_js_1.MessageFlags.Ephemeral,
            });
            return;
        }
        await interaction.deferReply({ flags: discord_js_1.MessageFlags.Ephemeral });
        try {
            await guild.setIcon((0, icons_1.readIcon)(icon));
            (0, rotation_1.markRotated)(icon.name);
            const recoloured = await (0, theme_1.syncThemeRole)(guild, icon.name);
            const preview = guild.iconURL({ size: 128 });
            console.log(`[seticon] ${interaction.user.tag} set "${icon.name}" as the icon of "${guild.name}" (${guild.id})`);
            await interaction.editReply({
                content: `Done: **${guild.name}** now uses \`${icon.name}\`` +
                    (requested ? "." : " (today's random pick).") +
                    (recoloured ? " The theme role colour followed." : "") +
                    (preview ? `\n[Preview](${preview})` : ""),
            });
        }
        catch (err) {
            console.error(`[seticon] Failed for "${guild.name}" (${guild.id}):`, err);
            await interaction.editReply({ content: explain(err) });
        }
    },
};
exports.default = command;
