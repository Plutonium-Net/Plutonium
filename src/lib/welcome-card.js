"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderWelcomeCard = renderWelcomeCard;
exports.hasWelcomeBackground = hasWelcomeBackground;
exports.welcomeBackgroundFile = welcomeBackgroundFile;
const fs = require("node:fs");
const path = require("node:path");
const { config } = require("./config");
// ── Copy: edit these two lines to change what the card says ──────────────────
const TITLE = (displayName) => ["Welcome to Plutonium Network,", displayName];
const SUBTITLE = (memberCount) => `Member #${memberCount}`;
// ─────────────────────────────────────────────────────────────────────────────
// ── Look: expressed as fractions of the canvas, so any background image works ─
const CARD_TARGET_WIDTH = 1200; // the background is scaled to this width
// Everything (shaded box, avatar, text) is confined to the top of the card; the
// bottom is left clear for the branding baked into the background image.
const CONTENT_REGION = 0.625; // fraction of the canvas height the content may use (1.25x the top half)
const BOX_INSET = 0.022; // gap between the frame and the shaded box (of width)
const BOX_RADIUS = 0.026; // shaded-box corner radius (of width)
const BOX_FILL = "rgba(10, 10, 12, 0.78)"; // the shaded box
const AVATAR_DIAMETER = 0.34; // of the box height
const AVATAR_CENTER_Y = 0.22; // of the box height
const AVATAR_FALLBACK_FILL = "#3a3a42";
const TITLE_Y = 0.5; // center of the first title line, of the box height
const TITLE_SIZE = 0.042; // of width
const TITLE_LINE_HEIGHT = 1.18; // multiple of the title font size
const TITLE_COLOR = "#ffffff";
const SUBTITLE_Y = 0.88; // of the box height
const SUBTITLE_SIZE = 0.024; // of width
const SUBTITLE_COLOR = "#b8b8bf";
// ─────────────────────────────────────────────────────────────────────────────
const WELCOME_DIR = path.resolve(__dirname, "..", "..", "assets", "welcome");
const FONT_DIR = path.resolve(__dirname, "..", "..", "assets", "fonts");
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const TITLE_FONT = "Poppins SemiBold";
const BODY_FONT = "Poppins";
// Fallbacks for the characters Poppins lacks — Cyrillic, Greek and symbols (Noto
// Sans), "fancy font" math letters (Noto Sans Math) and emoji (Noto Emoji).
// Bundled so the same glyphs render on Render, which has no system fonts.
const FALLBACK_FONTS = '"Noto Sans", "Noto Sans Math", "Noto Emoji", sans-serif';
const AVATAR_TIMEOUT_MS = 5000;
let canvasLib; // resolved once: the module, or false when it can't load
let fontsRegistered = false;
let backgroundCache; // { file, image } once loaded
let warnedMissingBackground = false;
function loadCanvas() {
    if (canvasLib !== undefined)
        return canvasLib;
    try {
        // Loaded lazily so a missing platform binary degrades to the text embed
        // instead of crashing the bot on startup.
        canvasLib = require("@napi-rs/canvas");
    }
    catch (err) {
        console.warn("[welcome] @napi-rs/canvas is unavailable, so the welcome stays a text embed:", err instanceof Error ? err.message : err);
        canvasLib = false;
    }
    return canvasLib;
}
function registerFonts(lib) {
    if (fontsRegistered)
        return;
    fontsRegistered = true;
    const fonts = [
        { file: path.join(FONT_DIR, "Poppins-SemiBold.ttf"), family: TITLE_FONT },
        { file: path.join(FONT_DIR, "Poppins-Regular.ttf"), family: BODY_FONT },
        { file: path.join(FONT_DIR, "NotoSans.ttf"), family: "Noto Sans" },
        { file: path.join(FONT_DIR, "NotoSansMath.ttf"), family: "Noto Sans Math" },
        { file: path.join(FONT_DIR, "NotoEmoji.ttf"), family: "Noto Emoji" },
    ];
    let registered = 0;
    for (const font of fonts) {
        try {
            if (fs.existsSync(font.file)) {
                lib.GlobalFonts.registerFromPath(font.file, font.family);
                registered += 1;
            }
        }
        catch (err) {
            console.warn(`[welcome] Couldn't register ${path.basename(font.file)}:`, err);
        }
    }
    if (registered === 0) {
        console.warn(`[welcome] No bundled fonts in ${FONT_DIR}: the card renders with a system font, which Render may not have. Commit assets/fonts/*.ttf and redeploy.`);
    }
}
function welcomeBackgroundFile() {
    if (config.welcomeBackground) {
        const configured = path.resolve(config.welcomeBackground);
        return fs.existsSync(configured) ? configured : undefined;
    }
    let entries;
    try {
        entries = fs.readdirSync(WELCOME_DIR);
    }
    catch {
        return undefined;
    }
    const match = entries
        .filter((entry) => IMAGE_EXTENSIONS.has(path.extname(entry).toLowerCase()))
        .sort((a, b) => a.localeCompare(b))[0];
    return match ? path.join(WELCOME_DIR, match) : undefined;
}
function hasWelcomeBackground() {
    return Boolean(welcomeBackgroundFile());
}
async function loadBackground(lib) {
    const file = welcomeBackgroundFile();
    if (!file)
        return undefined;
    if (backgroundCache && backgroundCache.file === file)
        return backgroundCache.image;
    const image = await lib.loadImage(fs.readFileSync(file));
    backgroundCache = { file, image };
    return image;
}
async function fetchAvatar(lib, url) {
    if (!url)
        return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AVATAR_TIMEOUT_MS);
    try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok)
            return undefined;
        return await lib.loadImage(Buffer.from(await response.arrayBuffer()));
    }
    catch {
        return undefined;
    }
    finally {
        clearTimeout(timer);
    }
}
function fitFont(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth)
        return;
    const font = ctx.font;
    const sizePattern = /(\d+(?:\.\d+)?)px/;
    const match = font.match(sizePattern);
    if (!match)
        return;
    let size = Number(match[1]);
    while (size > 12 && ctx.measureText(text).width > maxWidth) {
        size -= 2;
        ctx.font = font.replace(sizePattern, `${size}px`);
    }
}
async function renderWelcomeCard({ displayName, avatarUrl, memberNumber }) {
    if (!config.welcomeCard)
        return null;
    const lib = loadCanvas();
    if (!lib)
        return null;
    registerFonts(lib);
    let background;
    try {
        background = await loadBackground(lib);
    }
    catch (err) {
        console.error("[welcome] Couldn't read the welcome background image:", err);
        return null;
    }
    if (!background) {
        if (!warnedMissingBackground) {
            warnedMissingBackground = true;
            console.warn(`[welcome] No background image in ${WELCOME_DIR} (or WELCOME_CARD_BACKGROUND): the welcome stays a text embed. Drop a PNG/JPG there and redeploy.`);
        }
        return null;
    }
    try {
        const width = CARD_TARGET_WIDTH;
        const height = Math.round(background.height * (width / background.width));
        const canvas = lib.createCanvas(width, height);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(background, 0, 0, width, height);
        const inset = width * BOX_INSET;
        const boxTop = inset;
        const boxHeight = Math.max(1, height * CONTENT_REGION - inset * 2);
        ctx.fillStyle = BOX_FILL;
        ctx.beginPath();
        ctx.roundRect(inset, boxTop, width - inset * 2, boxHeight, width * BOX_RADIUS);
        ctx.fill();
        const diameter = boxHeight * AVATAR_DIAMETER;
        const centerX = width / 2;
        const centerY = boxTop + boxHeight * AVATAR_CENTER_Y;
        const avatar = await fetchAvatar(lib, avatarUrl);
        ctx.save();
        ctx.beginPath();
        ctx.arc(centerX, centerY, diameter / 2, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        if (avatar) {
            ctx.drawImage(avatar, centerX - diameter / 2, centerY - diameter / 2, diameter, diameter);
        }
        else {
            ctx.fillStyle = AVATAR_FALLBACK_FILL;
            ctx.fillRect(centerX - diameter / 2, centerY - diameter / 2, diameter, diameter);
        }
        ctx.restore();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const maxWidth = width - inset * 4;
        ctx.fillStyle = TITLE_COLOR;
        const titleSize = Math.round(width * TITLE_SIZE);
        const titleFont = `600 ${titleSize}px "${TITLE_FONT}", ${FALLBACK_FONTS}`;
        const titleLines = TITLE(displayName ?? "friend");
        const lineHeight = titleSize * TITLE_LINE_HEIGHT;
        const firstLineY = boxTop + boxHeight * TITLE_Y;
        for (let index = 0; index < titleLines.length; index += 1) {
            // Reset the font each line: fitFont shrinks it in place for long names.
            ctx.font = titleFont;
            const line = titleLines[index];
            fitFont(ctx, line, maxWidth);
            ctx.fillText(line, centerX, firstLineY + index * lineHeight);
        }
        ctx.fillStyle = SUBTITLE_COLOR;
        ctx.font = `${Math.round(width * SUBTITLE_SIZE)}px "${BODY_FONT}", ${FALLBACK_FONTS}`;
        const subtitle = SUBTITLE(memberNumber);
        fitFont(ctx, subtitle, maxWidth);
        ctx.fillText(subtitle, centerX, boxTop + boxHeight * SUBTITLE_Y);
        return canvas.toBuffer("image/png");
    }
    catch (err) {
        console.error("[welcome] Couldn't render the welcome card:", err);
        return null;
    }
}
