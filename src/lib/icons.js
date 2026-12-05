"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.listIcons = listIcons;
exports.findIcon = findIcon;
exports.readIcon = readIcon;
exports.dayKey = dayKey;
exports.pickForDay = pickForDay;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const ICONS_DIR = path.resolve(__dirname, "..", "..", "server_icons");
const ALLOWED_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp"]);
let cached;
let shuffled;
function listIcons() {
    if (cached)
        return cached;
    let entries = [];
    try {
        entries = fs.readdirSync(ICONS_DIR);
    }
    catch {
        entries = [];
    }
    cached = entries
        .filter((entry) => ALLOWED_EXTENSIONS.has(path.extname(entry).toLowerCase()))
        .sort((a, b) => a.localeCompare(b))
        .map((entry) => ({
        name: path.basename(entry, path.extname(entry)),
        file: path.join(ICONS_DIR, entry),
    }));
    if (cached.length === 0) {
        console.warn(`[icons] No usable images in ${ICONS_DIR}: /seticon and the daily rotation have nothing to apply.`);
    }
    return cached;
}
function findIcon(name) {
    const needle = name.trim().toLowerCase().replace(/^logo-/, "");
    if (!needle)
        return undefined;
    const icons = listIcons();
    return (icons.find((icon) => icon.name.toLowerCase() === needle) ??
        icons.find((icon) => icon.name.toLowerCase() === `logo-${needle}`) ??
        icons.find((icon) => icon.name.toLowerCase().endsWith(needle)) ??
        icons.find((icon) => icon.name.toLowerCase().includes(needle)));
}
function readIcon(icon) {
    return fs.readFileSync(icon.file);
}
function dayKey(date = new Date()) {
    return date.toISOString().slice(0, 10);
}
function dayOrdinal(day) {
    return Math.floor(Date.parse(`${day}T00:00:00.000Z`) / 86_400_000);
}
function shuffledIcons() {
    if (shuffled)
        return shuffled;
    const order = [...listIcons()];
    let seed = 0x9e3779b9;
    const nextSeed = () => {
        seed ^= seed << 13;
        seed >>>= 0;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        seed >>>= 0;
        return seed;
    };
    for (let index = order.length - 1; index > 0; index -= 1) {
        const swapWith = nextSeed() % (index + 1);
        const held = order[index];
        order[index] = order[swapWith];
        order[swapWith] = held;
    }
    shuffled = order;
    return shuffled;
}
function pickForDay(day) {
    const order = shuffledIcons();
    if (order.length === 0)
        return undefined;
    if (order.length === 1)
        return order[0];
    const position = ((dayOrdinal(day) % order.length) + order.length) % order.length;
    return order[position];
}
