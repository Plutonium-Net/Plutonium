"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.config = void 0;
require("dotenv/config");
function positiveInt(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? Math.trunc(number) : fallback;
}
function intInRange(value, fallback, min, max) {
    const number = Number(value);
    if (!Number.isFinite(number))
        return fallback;
    return Math.min(max, Math.max(min, Math.trunc(number)));
}
function requireEnv(name) {
    const value = process.env[name];
    if (!value) {
        console.error(`[config] Missing required env var ${name}.`);
        process.exit(1);
    }
    return value;
}
exports.config = {
    discordToken: requireEnv("DISCORD_TOKEN"),
    clientId: requireEnv("CLIENT_ID"),
    guildId: process.env.GUILD_ID,
    nodeEnv: process.env.NODE_ENV ?? "development",
    isProduction: (process.env.NODE_ENV ?? "development") === "production",
    welcomeChannelId: process.env.WELCOME_CHANNEL_ID ?? "1447166857994834065",
    welcomeCard: (process.env.WELCOME_CARD ?? "true").toLowerCase() !== "false",
    welcomeBackground: process.env.WELCOME_CARD_BACKGROUND ?? "",
    rotateIcons: (process.env.ROTATE_ICONS ?? "true").toLowerCase() !== "false",
    iconGuildId: process.env.ICON_GUILD_ID,
    syncBotAvatar: (process.env.SYNC_BOT_AVATAR ?? "true").toLowerCase() !== "false",
    themeRoleId: process.env.THEME_ROLE_ID ?? "1557219036549480518",
    syncRoleColor: (process.env.SYNC_ROLE_COLOR ?? "true").toLowerCase() !== "false",
    profileGuildId: process.env.PROFILE_GUILD_ID ?? "",
    registerCommands: (process.env.REGISTER_COMMANDS ?? "true").toLowerCase() !== "false",
    announcementsChannelId: process.env.ANNOUNCEMENTS_CHANNEL_ID ?? "1557540713334444032",
    // Forum channel whose posts are the partner ads shown on the website.
    partnersForumChannelId: process.env.PARTNERS_FORUM_CHANNEL_ID ?? "",
    // One thread id to leave out of the partner list, such as a rules post.
    partnersExcludeThreadId: (process.env.PARTNERS_EXCLUDE_THREAD_ID ?? "").trim(),
    announcementsRoleId: process.env.ANNOUNCEMENTS_ROLE_ID ?? "1557541085788639332",
    // Partner ping role panel: its own channel (falls back to the announcements
    // channel) and the role the buttons and bulk grant hand out.
    partnerPingChannelId: process.env.PARTNER_PING_CHANNEL_ID ?? process.env.ANNOUNCEMENTS_CHANNEL_ID ?? "1557540713334444032",
    partnerPingRoleId: process.env.PARTNER_PING_ROLE_ID ?? "",
    feedbackChannelId: process.env.FEEDBACK_CHANNEL_ID ?? "1556823271507234866",
    feedbackPingRoleId: process.env.FEEDBACK_PING_ROLE_ID ?? "",
    // Private Discord server and channel where encrypted pChat files are kept.
    pchatFilesGuildId: process.env.PCHAT_FILES_GUILD_ID ?? "",
    pchatFilesChannelId: process.env.PCHAT_FILES_CHANNEL_ID ?? "",
    pchatFilesApiKey: process.env.PCHAT_FILES_API_KEY ?? "",
    firebaseProjectId: process.env.FIREBASE_PROJECT_ID ?? "",
    firebaseConfigUrl: process.env.FIREBASE_CONFIG_URL ?? "https://accounting.cdn.plutoniumnet.work/config",
    // Verification. The panel channel itself lives in Firestore, not here; these
    // are the roles the panel hands out and the site it links to. A trailing
    // slash on the site url is trimmed when links are built.
    verifyRoleId: process.env.VERIFY_ROLE_ID ?? "1447166833592635536",
    unverifiedRoleId: process.env.UNVERIFIED_ROLE_ID ?? "1560456532708167710",
    verifySiteUrl: process.env.VERIFY_SITE_URL ?? "https://verify.plutoniumnet.work",
    verifyTokenSecret: process.env.VERIFY_TOKEN_SECRET ?? "",
    verifyCallbackSecret: process.env.VERIFY_CALLBACK_SECRET ?? "",
    // With a Turnstile secret the callback must carry a fresh, passing captcha
    // token; without one the human check is skipped.
    turnstileSecret: process.env.TURNSTILE_SECRET_KEY ?? "",
    verifyPingHourUtc: intInRange(process.env.VERIFY_PING_HOUR_UTC, 12, 0, 23),
    // The verification site runs in its own Firebase project (stelenaondiscord),
    // separate from the feedback one. The web API key is public — it ships in
    // the site's client code — so it is committed like the other plain values.
    verifyFirebaseProjectId: process.env.VERIFY_FIREBASE_PROJECT_ID ?? "stelenaondiscord",
    verifyFirebaseApiKey: process.env.VERIFY_FIREBASE_API_KEY ?? "AIzaSyB2B8nzInvinWSGZZ8nVbDXC2MUdpva0Xg",
    verifyFirebaseClientEmail: process.env.VERIFY_FIREBASE_CLIENT_EMAIL ?? "",
    verifyFirebasePrivateKey: process.env.VERIFY_FIREBASE_PRIVATE_KEY ?? "",
    statusEnabled: (process.env.STATUS_MONITOR ?? "true").toLowerCase() !== "false",
    statusIntervalMs: Math.max(15_000, positiveInt(process.env.STATUS_INTERVAL_MS, 60_000)),
    statusTimeoutMs: positiveInt(process.env.STATUS_TIMEOUT_MS, 10_000),
    statusSlowMs: positiveInt(process.env.STATUS_SLOW_MS, 2_500),
    statusTargetsUrl: process.env.STATUS_TARGETS_URL ?? "https://plutoniumnet.work/status.json",
    statusTargetsFile: process.env.STATUS_TARGETS_FILE ?? "status.json",
    statusTargetsRefreshMs: Math.max(30_000, positiveInt(process.env.STATUS_TARGETS_REFRESH_MS, 300_000)),
    // Audit log. Every action the bot takes is appended to botLogs in the same
    // Firebase project as verification. AUDIT_LOG=false turns the writes off
    // completely; the retention window becomes the expireAt field Firestore's
    // TTL policy deletes on.
    auditLogEnabled: (process.env.AUDIT_LOG ?? "true").toLowerCase() !== "false",
    auditLogRetentionDays: intInRange(process.env.AUDIT_LOG_RETENTION_DAYS, 30, 1, 3650),
};
