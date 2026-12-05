"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.needsRegistration = needsRegistration;
exports.syncCommands = syncCommands;
exports.startCommandSync = startCommandSync;
const discord_js_1 = require("discord.js");
const config_1 = require("./config");
const commands_1 = require("../commands");
const audit = require("./audit-log");
const IGNORED_FIELDS = new Set([
    "id",
    "application_id",
    "version",
    "guild_id",
    "integration_types",
    "contexts",
    "handler",
]);
function definition(entry) {
    return entry.data.toJSON();
}
function comparableKeys(a, b) {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])]
        .filter((key) => !IGNORED_FIELDS.has(key))
        .sort();
}
function signature(payload, keys) {
    const stable = {};
    for (const key of keys) {
        stable[key] = payload[key] ?? null;
    }
    return JSON.stringify(stable);
}
function scopeLabel() {
    return config_1.config.guildId ? `to guild ${config_1.config.guildId}` : "globally";
}
function needsRegistration(local, remote) {
    if (local.length !== remote.length)
        return true;
    const localByName = new Map(local.map((command) => [String(command.name), command]));
    return remote.some((remoteCommand) => {
        const localCommand = localByName.get(String(remoteCommand.name));
        if (!localCommand)
            return true;
        const keys = comparableKeys(localCommand, remoteCommand);
        return signature(localCommand, keys) !== signature(remoteCommand, keys);
    });
}
async function syncCommands() {
    const body = Object.values(commands_1.commands).map(definition);
    const rest = new discord_js_1.REST().setToken(config_1.config.discordToken);
    const route = config_1.config.guildId
        ? discord_js_1.Routes.applicationGuildCommands(config_1.config.clientId, config_1.config.guildId)
        : discord_js_1.Routes.applicationCommands(config_1.config.clientId);
    let registered = [];
    try {
        registered = (await rest.get(route)) ?? [];
    }
    catch (err) {
        console.warn("[commands] Couldn't list the current commands, registering anyway:", err);
    }
    const changed = needsRegistration(body, registered);
    if (!changed) {
        return { changed: false, count: registered.length, scope: scopeLabel(), names: Object.keys(commands_1.commands) };
    }
    const result = (await rest.put(route, { body }));
    return {
        changed: true,
        count: result.length,
        scope: scopeLabel(),
        names: result.map((command) => command.name),
    };
}
function startCommandSync(client) {
    if (!config_1.config.registerCommands) {
        console.log("[commands] Startup registration is off (REGISTER_COMMANDS=false).");
        return;
    }
    client.once(discord_js_1.Events.ClientReady, () => {
        syncCommands()
            .then((result) => {
            if (!result.changed) {
                console.log(`[commands] ${result.count} command(s) already up to date ${result.scope}.`);
                audit.logEvent({
                    category: "registration",
                    action: "commands.sync",
                    status: "skipped",
                    detail: `${result.count} command(s) already up to date ${result.scope}`,
                });
                return;
            }
            console.log(`[commands] Registered ${result.count} command(s) ${result.scope}: ${result.names.join(", ")}`);
            audit.logEvent({
                category: "registration",
                action: "commands.sync",
                detail: `Registered ${result.count} command(s) ${result.scope}: ${result.names.join(", ")}`,
            });
        })
            .catch((err) => {
            console.error("[commands] Startup registration failed: deployed commands may be stale:", err);
            audit.logEvent({
                category: "registration",
                action: "commands.sync",
                status: "error",
                detail: `Registration failed: ${err instanceof Error ? err.message : String(err)}`,
            });
        });
    });
}
