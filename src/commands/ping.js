"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const discord_js_1 = require("discord.js");
const command = {
    data: new discord_js_1.SlashCommandBuilder()
        .setName("ping")
        .setDescription("Check that Stelena is alive and measure latency"),
    async execute(interaction) {
        // Public reply, on purpose: /ping is the "is it alive" check everyone can run.
        const sent = await interaction.reply({ content: "Pinging…", withResponse: true });
        const roundTrip = sent.resource?.message?.createdTimestamp != null
            ? sent.resource.message.createdTimestamp - interaction.createdTimestamp
            : Date.now() - interaction.createdTimestamp;
        await interaction.editReply(`Pong! Round-trip: **${roundTrip}ms** · Websocket: **${Math.round(interaction.client.ws.ping)}ms**`);
    },
};
exports.default = command;