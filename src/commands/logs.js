"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const audit = require("../lib/audit-log");
// Reads the audit log back out of Firestore. Entries are stored newest-first by
// document id, so this walks the first pages and filters in code: the REST list
// method cannot order or filter on a field, and adding queries would need
// composite indexes that a one-document-per-event log does not deserve.
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 25;
const EMBED_COLOR = 0x5865f2;
const DETAIL_IN_EMBED = 140;
function clip(value, max) {
    if (typeof value !== "string")
        return "";
    return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}
function entryLine(entry) {
    const time = `<t:${Math.floor(entry.at / 1000)}:t>`;
    const detail = entry.detail ? ` — ${clip(entry.detail, DETAIL_IN_EMBED)}` : "";
    const actor = entry.actorTag ?? (entry.actorId ? `<@${entry.actorId}>` : null);
    const where = entry.guildName ? ` · ${clip(entry.guildName, 40)}` : "";
    return `${audit.statusIcon(entry.status)} ${time} **${entry.action}**${detail}${actor ? ` · ${actor}` : ""}${where}`;
}
function storageFailure(error) {
    if (error === "not_configured")
        return "Audit logging storage is not configured. Set the bot's Firebase credentials and redeploy.";
    console.error(`[logs] Could not read the audit log: ${error}`);
    return "I couldn't read the audit log just now. Try again shortly.";
}
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("logs")
        .setDescription("Show what Stelena has been doing recently")
        .addStringOption((option) => option
        .setName("category")
        .setDescription("Only show one kind of event")
        .setAutocomplete(true))
        .addUserOption((option) => option
        .setName("user")
        .setDescription("Only show events involving this member"))
        .addIntegerOption((option) => option
        .setName("page")
        .setDescription("Which page of results to show (default: 1)")
        .setMinValue(1))
        .addIntegerOption((option) => option
        .setName("limit")
        .setDescription(`Entries per page (default: ${DEFAULT_LIMIT}, max: ${MAX_LIMIT})`)
        .setMinValue(1)
        .setMaxValue(MAX_LIMIT)),
    async autocomplete(interaction) {
        const query = interaction.options.getFocused().trim().toLowerCase();
        const matches = audit.CATEGORIES
            .filter((category) => category.includes(query))
            .slice(0, 25)
            .map((category) => ({ name: category, value: category }));
        await interaction.respond(matches);
    },
    async execute(interaction) {
        const ephemeral = { flags: discord_js_1.MessageFlags.Ephemeral };
        if (!audit.isEnabled()) {
            await interaction.reply({
                content: "Audit logging is switched off (`AUDIT_LOG=false`), so there is nothing to show.",
                ...ephemeral,
            });
            return;
        }
        await interaction.deferReply(ephemeral);
        const category = interaction.options.getString("category")?.trim().toLowerCase() || null;
        const user = interaction.options.getUser("user");
        const page = Math.max(1, interaction.options.getInteger("page") ?? 1);
        const limit = Math.min(MAX_LIMIT, Math.max(1, interaction.options.getInteger("limit") ?? DEFAULT_LIMIT));
        const match = (entry) => (!user || entry.actorId === user.id) && (!category || entry.category === category);
        const result = await audit.readEntries({ want: page * limit, match });
        if (!result.ok) {
            await interaction.editReply({ content: storageFailure(result.error) });
            return;
        }
        const shown = result.entries.slice((page - 1) * limit, page * limit);
        if (shown.length === 0) {
            const filtered = Boolean(user || category);
            await interaction.editReply({
                content: page > 1
                    ? `No entries on page ${page}. Try a lower page number.`
                    : filtered
                        ? "Nothing in the log matches that filter yet."
                        : "Nothing has been logged yet.",
            });
            return;
        }
        const filters = [];
        if (category)
            filters.push(`category: ${category}`);
        if (user)
            filters.push(`member: ${user.tag}`);
        const footer = [
            `Page ${page}`,
            `${result.entries.length} matched`,
            `${result.scanned} scanned`,
            result.hasMore ? "more available" : null,
            result.truncated ? "scan limit reached" : null,
        ]
            .filter(Boolean)
            .join(" · ");
        const embed = new discord_js_1.EmbedBuilder()
            .setColor(EMBED_COLOR)
            .setTitle(category ? `📜 ${category} log` : "📜 Recent activity")
            .setDescription(shown.map(entryLine).join("\n"))
            .setFooter({ text: filters.length > 0 ? `${filters.join(" · ")} · ${footer}` : footer });
        await interaction.editReply({ embeds: [embed] });
    },
};
exports.default = command;
