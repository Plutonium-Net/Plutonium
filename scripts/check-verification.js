"use strict";
// Smoke checks for the verification system. The repo has no test runner, so this
// is the harness: `node scripts/check-verification.js` exits non-zero on the
// first thing that breaks. Everything here is offline — no Discord, no network.
// The one place a fetch is needed is stubbed, so the Firestore request shape
// (preconditions, masks, hashed document ids) is still checked.
process.env.DISCORD_TOKEN = process.env.DISCORD_TOKEN || "test-token";
process.env.CLIENT_ID = process.env.CLIENT_ID || "123456789012345678";
process.env.GUILD_ID = process.env.GUILD_ID || "1447166857994834065";
process.env.VERIFY_TOKEN_SECRET = process.env.VERIFY_TOKEN_SECRET || "test-secret-not-for-production";
process.env.VERIFY_FIREBASE_API_KEY = process.env.VERIFY_FIREBASE_API_KEY || "test-public-key";
const config = require("../src/lib/config").config;
const firestore = require("../src/lib/firestore");
const verification = require("../src/lib/verification");
const loop = require("../src/lib/verification-loop");
const store = require("../src/lib/verify-store");
const turnstile = require("../src/lib/turnstile");
const api = require("../src/lib/verification-api");
const feedback = require("../src/lib/feedback");
const command = require("../src/commands/verified").default;

const USER_ID = "1447166857994834065";
const GUILD_ID = "1447166857994834065";
const GUILD_NAME = "Plutonium";
let failures = 0;

function assert(condition, message) {
    if (!condition)
        throw new Error(message || "assertion failed");
}
function equal(actual, expected, message) {
    if (actual !== expected) {
        throw new Error(`${message || "value"}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
}
const tests = [];
function test(name, fn) {
    tests.push({ name, fn });
}

// --- tokens -----------------------------------------------------------------
test("a minted token verifies and carries its member, guild and expiry", () => {
    const { token, expiresAt } = verification.mintToken(USER_ID, GUILD_ID);
    const result = verification.verifyToken(token);
    assert(result.ok, `expected a valid token, got ${result.reason}`);
    equal(result.userId, USER_ID, "userId");
    equal(result.guildId, GUILD_ID, "guildId");
    equal(result.expiresAt, expiresAt, "expiresAt");
    assert(expiresAt > Date.now() + 14 * 60 * 1000, "expiry should be ~15 minutes out");
});

test("two minted tokens for the same member differ", () => {
    const first = verification.mintToken(USER_ID, GUILD_ID).token;
    const second = verification.mintToken(USER_ID, GUILD_ID).token;
    assert(first !== second, "tokens should not repeat");
    assert(verification.verifyToken(second).ok, "the second token should verify");
});

test("an expired token is rejected as expired", () => {
    const { token } = verification.mintToken(USER_ID, GUILD_ID, Date.now() - 16 * 60 * 1000);
    equal(verification.verifyToken(token).reason, "expired");
});

test("a token one second past its expiry is rejected", () => {
    const now = Date.now();
    const { token, expiresAt } = verification.mintToken(USER_ID, GUILD_ID, now);
    assert(verification.verifyToken(token, expiresAt - 1).ok, "still valid just before expiry");
    equal(verification.verifyToken(token, expiresAt).reason, "expired", "expired exactly at expiry");
});

test("a tampered signature is rejected", () => {
    const { token } = verification.mintToken(USER_ID, GUILD_ID);
    const [encoded, signature] = token.split(".");
    const flipped = signature.slice(0, -1) + (signature.endsWith("A") ? "B" : "A");
    equal(verification.verifyToken(`${encoded}.${flipped}`).reason, "bad_signature");
});

test("a tampered payload is rejected", () => {
    const { token } = verification.mintToken(USER_ID, GUILD_ID);
    const [encoded, signature] = token.split(".");
    const flipped = (encoded[0] === "A" ? "B" : "A") + encoded.slice(1);
    equal(verification.verifyToken(`${flipped}.${signature}`).reason, "bad_signature");
});

test("a token signed with another secret is rejected", () => {
    const original = config.verifyTokenSecret;
    config.verifyTokenSecret = "some-other-secret";
    const foreign = verification.mintToken(USER_ID, GUILD_ID).token;
    config.verifyTokenSecret = original;
    equal(verification.verifyToken(foreign).reason, "bad_signature");
});

test("malformed tokens are rejected without throwing", () => {
    for (const bad of ["", "nope", "a.b.c", ".", "abc.", ".def", "х.y", "a".repeat(600)]) {
        const result = verification.verifyToken(bad);
        equal(result.ok, false, `expected ${JSON.stringify(bad.slice(0, 12))} to be rejected`);
        assert(result.reason === "malformed", `expected malformed, got ${result.reason}`);
    }
});

test("a forged payload under a valid signature is rejected", () => {
    // Signing the wrong payload is exactly what an attacker without the secret
    // cannot do, so this checks the signature is bound to the payload.
    const forged = Buffer.from(["1", "2", "3", "4"].join("."), "utf8").toString("base64url");
    const signature = require("node:crypto")
        .createHmac("sha256", "not-the-secret")
        .update(forged)
        .digest("base64url");
    assert(!verification.verifyToken(`${forged}.${signature}`).ok, "a foreign signature must not verify");
});

test("links point at the configured site and tolerate a trailing slash", () => {
    const original = config.verifySiteUrl;
    config.verifySiteUrl = "https://example.com/verify/";
    equal(verification.linkFor("abc.def"), "https://example.com/verify?t=abc.def", "trimmed url");
    config.verifySiteUrl = "https://example.com/verify";
    equal(verification.linkFor("abc.def"), "https://example.com/verify?t=abc.def", "plain url");
    config.verifySiteUrl = original;
});

// --- configuration ----------------------------------------------------------
test("the agreed roles and project are the defaults", () => {
    equal(config.verifyRoleId, "1447166833592635536", "verified role");
    equal(config.unverifiedRoleId, "1560456532708167710", "unverified role");
    equal(config.verifyFirebaseProjectId, "stelenaondiscord", "firebase project");
    equal(config.verifyPingHourUtc, 12, "ping hour");
});

// --- daily ping -------------------------------------------------------------
test("the ping fires at the hour, once a day", () => {
    const at = (iso) => new Date(iso);
    equal(loop.shouldPing(at("2026-10-15T11:59:00Z"), null, 12), false, "before the hour");
    equal(loop.shouldPing(at("2026-10-15T12:00:00Z"), null, 12), true, "exactly at the hour");
    equal(loop.shouldPing(at("2026-10-15T23:30:00Z"), null, 12), true, "later the same day");
    equal(loop.shouldPing(at("2026-10-15T12:00:00Z"), "2026-10-15", 12), false, "already pinged today");
    equal(loop.shouldPing(at("2026-10-15T12:00:00Z"), "2026-10-14", 12), true, "pinged yesterday");
    equal(loop.shouldPing(at("2026-10-15T00:30:00Z"), null, 0), true, "midnight schedule");
    equal(loop.shouldPing(at("2026-10-15T00:30:00Z"), "2026-10-14", 0), true, "crossed midnight");
    equal(loop.utcDateKey(at("2026-10-15T23:59:59Z")), "2026-10-15", "date key");
});

// --- enforcement ------------------------------------------------------------
test("only stray human messages in the panel channel are deleted", () => {
    const state = { panelChannelId: "100", panelMessageId: "panel-1" };
    const base = { id: "m", channelId: "100", author: { bot: false }, system: false, webhookId: null };
    equal(verification.shouldDeleteMessage({ ...base }, state), true, "a human message");
    equal(verification.shouldDeleteMessage({ ...base, id: "panel-1" }, state), false, "the panel itself");
    equal(verification.shouldDeleteMessage({ ...base, channelId: "200" }, state), false, "another channel");
    equal(verification.shouldDeleteMessage({ ...base, author: { bot: true } }, state), false, "a bot message");
    equal(verification.shouldDeleteMessage({ ...base, webhookId: "w1" }, state), false, "a webhook message");
    equal(verification.shouldDeleteMessage({ ...base, system: true }, state), false, "a system notice");
    equal(verification.shouldDeleteMessage({ ...base }, null), false, "no panel channel configured");
    equal(verification.shouldDeleteMessage({ ...base }, { panelChannelId: null }), false, "disabled panel channel");
});

// --- firestore codec --------------------------------------------------------
test("typed values survive a round trip", () => {
    const data = {
        string: "hello",
        integer: 1750000000123,
        float: 1.5,
        yes: true,
        no: false,
        empty: null,
        nested: { deep: "value", n: 3 },
        list: ["a", 2, false],
    };
    const encoded = JSON.parse(JSON.stringify(firestore.encodeFields(data)));
    assert(encoded.integer.integerValue === "1750000000123", "integers are strings on the wire");
    const decoded = firestore.decodeFields(encoded);
    equal(JSON.stringify(decoded), JSON.stringify(data), "round trip");
    equal(firestore.decodeValue({ geoPointValue: {} }), null, "unknown types decode to null");
});

test("undefined fields are dropped instead of stored as null", () => {
    const encoded = firestore.encodeFields({ keep: "x", drop: undefined });
    equal(Object.keys(encoded).join(","), "keep", "only defined fields are sent");
});

// --- store ------------------------------------------------------------------
const requests = [];
function stubFetch(handler) {
    global.fetch = async (url, options = {}) => {
        // Firestore sends JSON; Turnstile's siteverify sends a form body.
        let body = options.body ?? null;
        if (typeof body === "string") {
            try {
                body = JSON.parse(body);
            }
            catch (_) {
                // Leave form-encoded bodies as the raw string.
            }
        }
        requests.push({ url: String(url), method: options.method || "GET", body });
        const res = handler({ url: String(url), method: options.method || "GET", body });
        return {
            ok: res.status >= 200 && res.status < 300,
            status: res.status,
            headers: { get: () => null },
            json: async () => res.body,
            text: async () => (res.body === undefined ? "" : JSON.stringify(res.body)),
        };
    };
}

test("a link round-trips through the store and is consumed exactly once", async () => {
    const token = verification.mintToken(USER_ID, GUILD_ID).token;
    const hash = store.hashToken(token);
    store.resetStoreCache();
    requests.length = 0;
    let consumed = false;
    stubFetch((req) => {
        if (req.method === "GET") {
            return {
                status: 200,
                body: {
                    name: `projects/x/databases/(default)/documents/verifyLinks/${hash}`,
                    updateTime: "2026-10-15T12:00:00.000000Z",
                    fields: {
                        userId: { stringValue: USER_ID },
                        guildId: { stringValue: GUILD_ID },
                        expiresAt: { integerValue: String(Date.now() + 60000) },
                        used: { booleanValue: false },
                    },
                },
            };
        }
        // The second write with the same precondition loses the race.
        if (consumed)
            return { status: 409, body: { error: { status: "ABORTED", message: "precondition failed" } } };
        consumed = true;
        return { status: 200, body: { fields: { used: { booleanValue: true } } } };
    });

    const read = await store.readLink(hash);
    assert(read.ok, "read succeeded");
    equal(read.link.userId, USER_ID, "link owner");
    equal(read.link.used, false, "not used yet");
    assert(read.updateTime, "the document's updateTime came back");

    const first = await store.consumeLink(hash, read.updateTime);
    assert(first.ok, `first consume should win, got ${first.error}`);
    const second = await store.consumeLink(hash, read.updateTime);
    equal(second.error, "conflict", "second consume loses");

    // The token itself must never be stored: the document id is its hash.
    const urls = requests.map((req) => req.url).join(" ");
    assert(!urls.includes(token), "the raw token must not appear in any request");
    assert(urls.includes(hash), "requests are keyed by the token hash");
    assert(urls.includes("key=test-public-key"), "the public API key is used when no service account is set");

    const write = requests.find((req) => req.method === "PATCH");
    // Preconditions ride as query parameters on the REST patch method.
    assert(write.url.includes(`currentDocument.updateTime=${encodeURIComponent(read.updateTime)}`), "the write carries the precondition");
    assert(write.body.fields.used.booleanValue === true, "the write marks the link used");
    assert(write.url.includes("updateMask.fieldPaths=used"), "a field mask limits the write");
});

test("a missing link is reported as missing, not as an error", async () => {
    stubFetch(() => ({ status: 404, body: { error: { status: "NOT_FOUND" } } }));
    const result = await store.readLink("0".repeat(64));
    assert(result.ok, "read is not an error");
    equal(result.link, null, "no link");
});

test("a link that vanished before consumption conflicts instead of resurrecting", async () => {
    // Firestore reports a failed precondition as 400/FAILED_PRECONDITION, and a
    // conditional write against a document that no longer exists as a plain 404.
    // Neither may look like a successful consume.
    stubFetch(() => ({ status: 400, body: { error: { status: "FAILED_PRECONDITION", message: "no entity" } } }));
    equal((await store.consumeLink("1".repeat(64), null)).error, "conflict", "FAILED_PRECONDITION is a conflict");
    stubFetch(() => ({ status: 404, body: { error: { status: "NOT_FOUND" } } }));
    equal((await store.consumeLink("2".repeat(64), "t1")).error, "conflict", "a vanished document is a conflict");
    stubFetch(() => ({ status: 404, body: { error: { status: "NOT_FOUND" } } }));
    assert((await store.readLink("3".repeat(64))).ok, "a 404 read is still a normal empty answer");
});

test("state reads and writes cache the panel channel", async () => {
    store.resetStoreCache();
    let stored = null;
    stubFetch((req) => {
        if (req.method === "GET")
            return stored ? { status: 200, body: { updateTime: "t1", fields: stored } } : { status: 404, body: {} };
        stored = req.body.fields;
        return { status: 200, body: { fields: stored } };
    });
    const empty = await store.readState({ fresh: true });
    equal(empty.state, null, "no panel channel yet");
    const written = await store.writeState({ panelChannelId: "5", panelMessageId: "p", pingMessageId: null, lastPingDate: null });
    assert(written.ok, "state write succeeded");
    equal(written.state.panelChannelId, "5", "written channel");
    const cached = await store.readState();
    assert(cached.cached === true, "the second read comes from the cache");
    equal(cached.state.panelChannelId, "5", "cached channel");
});

test("an unconfigured or unreachable store degrades instead of throwing", async () => {
    store.resetStoreCache();
    global.fetch = async () => {
        throw new Error("network down");
    };
    const result = await store.readState({ fresh: true });
    equal(result.ok, false, "the read reports failure");
    equal(result.state, null, "with no last known state");
});

// --- the verified roster ----------------------------------------------------
const ROSTER_GUILD = "1447166857994834065";
function verifiedDocument(id, guildId, verifiedAt) {
    return {
        name: `projects/x/databases/(default)/documents/verifiedUsers/${id}`,
        fields: {
            guildId: guildId ? { stringValue: guildId } : { nullValue: null },
            verifiedAt: { integerValue: String(verifiedAt) },
            method: { stringValue: "captcha" },
        },
    };
}

test("the roster pages through the collection and keeps only this guild", async () => {
    requests.length = 0;
    stubFetch((req) => {
        assert(req.url.includes("/documents/verifiedUsers"), "the collection is listed");
        if (!req.url.includes("pageToken=next-page")) {
            return {
                status: 200,
                body: {
                    documents: [
                        verifiedDocument("1", ROSTER_GUILD, 1000),
                        verifiedDocument("2", "999999999999999999", 2000),
                        // A record written before guilds were stored must not leak
                        // into this server's roster.
                        verifiedDocument("3", null, 3000),
                    ],
                    nextPageToken: "next-page",
                },
            };
        }
        return {
            status: 200,
            body: { documents: [verifiedDocument("4", ROSTER_GUILD, 4000), verifiedDocument("5", ROSTER_GUILD, 500)] },
        };
    });
    const result = await store.listVerifiedUsers({ guildId: ROSTER_GUILD });
    assert(result.ok, `expected a roster, got ${result.error}`);
    equal(result.users.map((user) => user.userId).join(","), "4,1,5", "newest first, other guilds dropped");
    equal(result.users[0].verifiedAt, 4000, "verifiedAt decodes as a number");
    equal(result.users[0].method, "captcha", "method decodes");
    equal(result.scanned, 5, "every document was scanned");
    assert(requests[0].url.includes("pageSize=300"), "pages are requested in bulk");
    assert(requests[1].url.includes("pageToken=next-page"), "the second page is followed");
});

test("an empty verification collection is an empty roster, not an error", async () => {
    stubFetch(() => ({ status: 200, body: {} }));
    const result = await store.listVerifiedUsers({ guildId: ROSTER_GUILD });
    assert(result.ok, "empty is fine");
    equal(result.users.length, 0, "no members");
    equal(result.truncated, false, "nothing was cut off");
});

test("a roster read without a guild is refused before touching the network", async () => {
    requests.length = 0;
    stubFetch(() => ({ status: 200, body: {} }));
    equal((await store.listVerifiedUsers({})).error, "no_guild", "a guild is required");
    equal(requests.length, 0, "nothing was fetched");
    equal(store.isVerifiedForGuild({ guildId: ROSTER_GUILD }, ROSTER_GUILD), true, "same guild");
    equal(store.isVerifiedForGuild({ guildId: null }, ROSTER_GUILD), false, "legacy record");
    equal(store.isVerifiedForGuild({ guildId: ROSTER_GUILD }, null), false, "no guild asked for");
});

test("a failing roster read reports storage instead of an empty list", async () => {
    stubFetch(() => ({ status: 500, body: { error: { status: "INTERNAL" } } }));
    const result = await store.listVerifiedUsers({ guildId: ROSTER_GUILD });
    equal(result.ok, false, "the failure surfaces");
    equal(result.error, "storage", "and is not mistaken for an empty roster");
});

// --- the command ------------------------------------------------------------
// Loaded directly rather than through the registry: the smoke script should not
// need every unrelated command (and its native dependencies) to check this one.
test("/verified is a Manage Server command with an optional page", () => {
    const json = command.data.toJSON();
    equal(json.name, "verified", "name");
    equal(String(json.description), "List the members who have passed verification", "description");
    equal(json.default_member_permissions, "32", "restricted to Manage Server");
    equal(json.options.length, 1, "one option");
    equal(json.options[0].name, "page", "the option is page");
    equal(json.options[0].required ?? false, false, "and it is optional");
    equal(typeof command.execute, "function", "it is executable");
});

function fakeVerifiedInteraction({ page = null, guild = { id: GUILD_ID } } = {}) {
    const calls = [];
    const interaction = {
        guild,
        options: { getInteger: (name) => (name === "page" ? page : null) },
        deferReply: async () => { calls.push({ type: "defer" }); },
        editReply: async (payload) => { calls.push({ type: "edit", payload }); },
        reply: async (payload) => { calls.push({ type: "reply", payload }); },
    };
    return { interaction, calls };
}

test("the command renders a page of the roster, clamped to the last page", async () => {
    const original = store.listVerifiedUsers;
    const users = Array.from({ length: 30 }, (_, index) => ({
        userId: String(100 + index),
        verifiedAt: 1700000000000 + index,
    }));
    store.listVerifiedUsers = async ({ guildId }) => {
        equal(guildId, GUILD_ID, "the roster is scoped to the invoking guild");
        return { ok: true, users, scanned: 30, truncated: false };
    };
    try {
        const { interaction, calls } = fakeVerifiedInteraction({ page: 9 });
        await command.execute(interaction);
        equal(calls[0].type, "defer", "the reply is deferred while storage is read");
        equal(calls[1].type, "edit", "then filled in");
        equal(calls[1].payload.flags, undefined, "the deferred reply already marked itself private");
        const embed = calls[1].payload.embeds[0].data;
        equal(embed.title, "✅ Verified members", "title");
        equal(embed.description.split("\n").length, 5, "a page past the end shows the last page");
        assert(embed.description.includes(`<@${users[29].userId}>`), "the last member is on it");
        assert(!embed.description.includes(`<@${users[0].userId}>`), "the first page's members are not");
        assert(embed.footer.text.includes("Page 2/2"), `footer page: ${embed.footer.text}`);
        assert(embed.footer.text.includes("30 verified"), "footer carries the total");
    }
    finally {
        store.listVerifiedUsers = original;
    }
});

test("the command explains an empty roster and a storage failure", async () => {
    const original = store.listVerifiedUsers;
    try {
        store.listVerifiedUsers = async () => ({ ok: true, users: [], scanned: 0, truncated: false });
        const empty = fakeVerifiedInteraction();
        await command.execute(empty.interaction);
        assert(String(empty.calls[1].payload.content).includes("No one has verified"), "empty roster copy");

        store.listVerifiedUsers = async () => ({ ok: false, error: "not_configured" });
        const unconfigured = fakeVerifiedInteraction();
        await command.execute(unconfigured.interaction);
        assert(String(unconfigured.calls[1].payload.content).includes("not configured"), "unconfigured copy");

        store.listVerifiedUsers = async () => ({ ok: false, error: "storage" });
        const broken = fakeVerifiedInteraction();
        await command.execute(broken.interaction);
        assert(/couldn't read/i.test(String(broken.calls[1].payload.content)), "storage failure copy");

        store.listVerifiedUsers = async () => {
            throw new Error("should not be called outside a guild");
        };
        const outside = fakeVerifiedInteraction({ guild: null });
        await command.execute(outside.interaction);
        equal(outside.calls[0].type, "reply", "outside a server it answers immediately");
        assert(outside.calls[0].payload.flags, "privately");
    }
    finally {
        store.listVerifiedUsers = original;
    }
});

// --- captcha ----------------------------------------------------------------
test("a passing captcha token is accepted, a rejected one is not", async () => {
    const original = config.turnstileSecret;
    config.turnstileSecret = "turnstile-test-secret";
    requests.length = 0;
    stubFetch(() => ({ status: 200, body: { success: true, hostname: "verify.plutoniumnet.work" } }));
    const passed = await turnstile.verifyTurnstile("a-token", { ip: "203.0.113.7" });
    assert(passed.ok, `expected a pass, got ${passed.reason}`);
    equal(passed.hostname, "verify.plutoniumnet.work", "hostname");
    equal(requests[0].url, "https://challenges.cloudflare.com/turnstile/v0/siteverify", "siteverify url");
    assert(requests[0].body.includes("secret=turnstile-test-secret"), "the secret is sent");
    assert(requests[0].body.includes("remoteip=203.0.113.7"), "the visitor ip is sent");

    stubFetch(() => ({ status: 200, body: { success: false, "error-codes": ["timeout-or-duplicate"] } }));
    const failed = await turnstile.verifyTurnstile("a-token");
    equal(failed.ok, false, "a rejected token fails");
    equal(failed.reason, "rejected", "reason");
    assert(failed.codes.includes("timeout-or-duplicate"), "error codes surface");

    stubFetch(() => ({ status: 400, body: { success: false } }));
    equal((await turnstile.verifyTurnstile("a-token")).reason, "http_400", "a bad request surfaces");
    global.fetch = async () => {
        throw new Error("offline");
    };
    equal((await turnstile.verifyTurnstile("a-token")).reason, "unreachable", "a network failure is not a pass");
    equal((await turnstile.verifyTurnstile("")).reason, "missing_token", "an empty token is not a pass");

    config.turnstileSecret = "";
    equal((await turnstile.verifyTurnstile("a-token")).reason, "not_configured", "with no secret the check reports itself unconfigured");
    equal(turnstile.isCaptchaRequired(), false, "and is not required");
    config.turnstileSecret = original;
});

// --- the endpoint, with a captcha configured --------------------------------
function fakeRequest({ body = "", headers = {}, ip = "203.0.113.7" } = {}) {
    const req = new (require("node:events").EventEmitter)();
    req.method = "POST";
    req.headers = headers;
    req.socket = { remoteAddress: ip };
    // Deliver the body after the handler has attached its listeners.
    process.nextTick(() => {
        if (body)
            req.emit("data", Buffer.from(body));
        req.emit("end");
    });
    return req;
}
function fakeResponse() {
    return {
        statusCode: null,
        headersSent: false,
        body: "",
        setHeader() { },
        writeHead(status) {
            this.statusCode = status;
            this.headersSent = true;
        },
        end(chunk) {
            this.body += chunk ?? "";
            this.headersSent = true;
        },
    };
}
const guildlessClient = { guilds: { cache: { get: () => null } } };

async function postCompletion(body, headers) {
    requests.length = 0;
    const res = fakeResponse();
    await api.handleVerifyCompleteRequest(fakeRequest({ body: JSON.stringify(body), headers }), res, guildlessClient);
    return res;
}

function withSecrets({ turnstileSecret, callbackSecret }, fn) {
    const before = { turnstile: config.turnstileSecret, callback: config.verifyCallbackSecret };
    config.turnstileSecret = turnstileSecret;
    config.verifyCallbackSecret = callbackSecret;
    return Promise.resolve()
        .then(fn)
        .finally(() => {
        config.turnstileSecret = before.turnstile;
        config.verifyCallbackSecret = before.callback;
    });
}

test("without a passing captcha the request is refused before the link is read", async () => {
    const token = verification.mintToken(USER_ID, GUILD_ID).token;
    await withSecrets({ turnstileSecret: "turnstile-test-secret", callbackSecret: "callback-secret" }, async () => {
        stubFetch(() => ({ status: 500, body: {} }));
        const res = await postCompletion({ token }, { "x-verify-secret": "callback-secret" });
        equal(res.statusCode, 403, "status");
        assert(JSON.parse(res.body).error === "captcha_failed", "error code");
        equal(requests.length, 0, "nothing was called — the link was not touched");
    });
});

test("a failed captcha is refused and a passing one proceeds to the link", async () => {
    const token = verification.mintToken(USER_ID, GUILD_ID).token;
    await withSecrets({ turnstileSecret: "turnstile-test-secret", callbackSecret: "callback-secret" }, async () => {
        stubFetch((req) => {
            if (req.url.includes("siteverify"))
                return { status: 200, body: { success: false, "error-codes": ["invalid-input-response"] } };
            return { status: 404, body: { error: { status: "NOT_FOUND" } } };
        });
        const refused = await postCompletion({ token, captchaToken: "stale" }, { "x-verify-secret": "callback-secret" });
        equal(refused.statusCode, 403, "a stale token is refused");
        equal(requests.filter((req) => req.url.includes("/verifyLinks/")).length, 0, "the link was left alone");

        stubFetch((req) => {
            if (req.url.includes("siteverify"))
                return { status: 200, body: { success: true } };
            return { status: 404, body: { error: { status: "NOT_FOUND" } } };
        });
        const proceeded = await postCompletion({ token, captchaToken: "fresh" }, { "x-verify-secret": "callback-secret" });
        equal(proceeded.statusCode, 404, "it reached the link lookup");
        assert(requests.some((req) => req.url.includes("/verifyLinks/")), "the link was looked up");
    });
});

test("with no captcha secret the endpoint behaves exactly as before", async () => {
    const token = verification.mintToken(USER_ID, GUILD_ID).token;
    await withSecrets({ turnstileSecret: "", callbackSecret: "callback-secret" }, async () => {
        stubFetch(() => ({ status: 404, body: { error: { status: "NOT_FOUND" } } }));
        const res = await postCompletion({ token }, { "x-verify-secret": "callback-secret" });
        equal(res.statusCode, 404, "no captcha is asked for");
        assert(!requests.some((req) => req.url.includes("siteverify")), "siteverify was not called");
    });
});

test("an unauthenticated caller is rejected whatever else it sends", async () => {
    const token = verification.mintToken(USER_ID, GUILD_ID).token;
    await withSecrets({ turnstileSecret: "turnstile-test-secret", callbackSecret: "callback-secret" }, async () => {
        stubFetch(() => ({ status: 200, body: { success: true } }));
        const res = await postCompletion({ token, captchaToken: "fresh" }, {});
        equal(res.statusCode, 401, "status");
        assert(!requests.some((req) => req.url.includes("siteverify")), "the captcha isn't even checked for an unauthenticated caller");
    });
});

// --- volume is not a reason to refuse ---------------------------------------
test("traffic from one connection never gets a completion refused", async () => {
    const token = verification.mintToken(USER_ID, GUILD_ID).token;
    const statuses = [];
    await withSecrets({ turnstileSecret: "", callbackSecret: "callback-secret" }, async () => {
        stubFetch(() => ({ status: 404, body: { error: { status: "NOT_FOUND" } } }));
        for (let i = 0; i < 30; i += 1) {
            const res = await postCompletion({ token }, { "x-verify-secret": "callback-secret" });
            statuses.push(res.statusCode);
        }
    });
    assert(!statuses.includes(429), `nothing was throttled (saw ${[...new Set(statuses)].join(", ")})`);
    assert(statuses.every((status) => status === 404), "every completion reached the link lookup");
});

test("the feedback intake refuses nothing for volume either", async () => {
    const statuses = [];
    for (let i = 0; i < 30; i += 1) {
        const res = fakeResponse();
        // What the body holds is beside the point here: this check is about how
        // many requests from one address are allowed through.
        await feedback.handleFeedbackRequest(fakeRequest({ body: "{}" }), res, guildlessClient);
        statuses.push(res.statusCode);
    }
    assert(!statuses.includes(429), `no report was throttled (saw ${[...new Set(statuses)].join(", ")})`);
    equal(statuses[0], 422, "an empty submission is answered on its content");
    assert(statuses.every((status) => status === statuses[0]), "and the thirtieth is treated like the first");
});

// --- the message a verified member is sent ----------------------------------
function guildForCompletion({ dmFails = false } = {}) {
    const sent = [];
    const roles = new Map([[config.verifyRoleId, { id: config.verifyRoleId, name: "Verified" }]]);
    if (config.unverifiedRoleId)
        roles.set(config.unverifiedRoleId, { id: config.unverifiedRoleId, name: "Unverified" });
    const held = config.unverifiedRoleId ? new Map([[config.unverifiedRoleId, roles.get(config.unverifiedRoleId)]]) : new Map();
    const member = {
        id: USER_ID,
        user: { tag: "tester#0001", bot: false },
        roles: { cache: held, add: async () => { }, remove: async () => { } },
        send: (payload) => {
            sent.push(payload);
            return dmFails
                ? Promise.reject(Object.assign(new Error("Cannot send messages to this user"), { code: 50007 }))
                : Promise.resolve({ id: "1" });
        },
    };
    const guild = {
        id: GUILD_ID,
        name: GUILD_NAME,
        roles: { cache: roles },
        members: { cache: new Map([[USER_ID, member]]), resolve: () => member },
    };
    const client = { guilds: { cache: new Map([[GUILD_ID, guild]]) } };
    return { client, member, sent };
}

test("a member who passes is told directly, by an embed that names the server", async () => {
    const { client, sent } = guildForCompletion();
    const result = await verification.completeVerification(client, { userId: USER_ID, guildId: GUILD_ID });
    equal(result.ok, true, "the completion succeeded");
    equal(sent.length, 1, "exactly one direct message");
    const embed = sent[0]?.embeds?.[0]?.data;
    assert(embed, "the message is an embed, not plain text");
    assert(String(embed.title).includes(`You're verified in ${GUILD_NAME}`), `the title names the server: ${embed.title}`);
    assert(String(embed.description).includes("roles are updated"), "and says the roles changed");
    assert(!JSON.stringify(embed).includes("\u2014"), "no em dashes, matching the panel copy");
});

test("a member who has direct messages closed is still verified", async () => {
    const { client, sent } = guildForCompletion({ dmFails: true });
    const result = await verification.completeVerification(client, { userId: USER_ID, guildId: GUILD_ID });
    equal(result.ok, true, "the verification still succeeds");
    equal(result.granted, true, "and the role was granted");
    equal(sent.length, 1, "the attempt was made anyway");
});

// A refused message is sent in the background, so a rejection nobody handles
// would take the bot down later. Nothing else in this file would notice that.
test("a refused message doesn't escape as an unhandled rejection", async () => {
    const escapes = [];
    const watch = (reason) => escapes.push(reason);
    process.on("unhandledRejection", watch);
    try {
        const { client } = guildForCompletion({ dmFails: true });
        await verification.completeVerification(client, { userId: USER_ID, guildId: GUILD_ID });
        // Give the rejection a turn to surface, the way it would in a running bot.
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    finally {
        process.off("unhandledRejection", watch);
    }
    equal(escapes.length, 0, `nothing was left dangling (saw ${escapes.length})`);
});

async function main() {
    console.log("Verification smoke checks\n");
    for (const { name, fn } of tests) {
        try {
            await fn();
            console.log(`  ok   ${name}`);
        }
        catch (err) {
            failures += 1;
            console.error(`  FAIL ${name}\n         ${err.message}`);
        }
    }
    console.log(`\n${tests.length - failures}/${tests.length} checks passed.`);
    process.exit(failures === 0 ? 0 : 1);
}
main();
