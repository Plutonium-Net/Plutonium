"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.commands = void 0;
const commandModules = {
    ping: require("./ping").default,
    help: require("./help").default,
    say: require("./say").default,
    purge: require("./purge").default,
    seticon: require("./seticon").default,
    simstatus: require("./simstatus").default,
    endstatussim: require("./endstatussim").default,
    testwelcome: require("./testwelcome").default,
    rewelcome: require("./rewelcome").default,
    announcements: require("./announcements").default,
    partnerping: require("./partnerping").default,
    panelchannel: require("./panelchannel").default,
    unverified: require("./unverified").default,
    verified: require("./verified").default,
    logs: require("./logs").default,
    servers: require("./servers").default,
    invite: require("./invite").default,
    leave: require("./leave").default,
};
exports.commands = commandModules;
