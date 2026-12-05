"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const register_1 = require("./lib/register");
async function main() {
    const result = await (0, register_1.syncCommands)();
    if (result.changed) {
        console.log(`Successfully registered ${result.count} command(s) ${result.scope}: ${result.names.join(", ")}.`);
    }
    else {
        console.log(`Already up to date: ${result.count} command(s) ${result.scope}.`);
    }
    if (!result.changed && result.count === 0) {
        console.log("No commands are defined in src/commands/index.js.");
    }
}
main().catch((err) => {
    console.error("Failed to register commands:", err);
    process.exit(1);
});
