"use strict";
// Smoke checks for the audit log. The repo has no test runner, so this is the
// harness: `node scripts/check-audit-log.js` exits non-zero on the first thing
// that breaks. Everything here is offline. Every fetch is stubbed, so the
// Firestore request shape (document ids, masks, typed timestamps) is still
// checked, and /logs is driven through a fake interaction.
process.env.DISCORD_TOKEN = process.env.DISCORD_TOKEN || "test-token";
process.env.CLIENT_ID = process.env.CLIENT_ID || "123456789012345678";
process.env.VERIFY_FIREBASE_PROJECT_ID = process.env.VERIFY_FIREBASE_PROJECT_ID || "stelenaondiscord";
process.env.VERIFY_FIREBASE_API_KEY = process.env.VERIFY_FIREBASE_API_KEY || "test-public-key";
process.env.AUDIT_LOG = "true";
process.env.AUDIT_LOG_RETENTION_DAYS = "30";
const config = require("../src/lib/config").config;
const audit = require("../src/lib/audit-log");
const logsCommand = require("../src/commands/logs").default;

const PROJECT = config.verifyFirebaseProjectId;
const COLLECTION_URL = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/botLogs`;
let failures = 0;
const requests = [];

function assert(condition, message) {
    if (!condition)
        throw new Error(message || "assertion failed");
}
function equal(actual, expected, message) {
    if (actual !== expected)
        throw new Error(`${message || "value"}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
const tests = [];
function test(name, fn) {
    tests.push({ name, fn });
}

// --- fetch stub -------------------------------------------------------------
// firestore.js only ever calls fetch(url, { method, headers, body }) and reads
// res.ok / res.status / res.text(). One stub covers the token exchange and the
// document calls; no test is allowed to reach the network.
let responder = () => ({ status: 200, body: {} });
global.fetch = async (url, options = {}) => {
    const request = {
        url: String(url),
        method: options.method ?? "GET",
        body: options.body ? JSON.parse(options.body) : null,
    };
    requests.push(request);
    const reply = await responder(request);
    const text = reply.body === undefined || reply.body === null ? "" : JSON.stringify(reply.body);
    return {
        ok: reply.status >= 200 && reply.status < 300,
        status: reply.status,
        text: async () => text,
        json: async () => (text ? JSON.parse(text) : {}),
    };
};
function resetStub(next) {
    requests.length = 0;
    responder = next ?? (() => ({ status: 200, body: {} }));
}
function documentBody(documents) {
    return { documents };
}

// --- ids --------------------------------------------------------------------
test("document ids sort newest first", () => {
    const newer = audit.documentId(2_000_000, "aa");
    const older = audit.documentId(1_000_000, "zz");
    assert(newer < older, `expected ${newer} to sort before ${older}`);
    assert(/^\d{13}-/.test(newer), `unexpected id shape: ${newer}`);
});

test("two events in the same millisecond get different ids", () => {
    assert(audit.documentId(1_000, "aa") !== audit.documentId(1_000, "bb"), "ids collided");
});

// --- writes -----------------------------------------------------------------
test("logEvent writes one document with a typed TTL timestamp", async () => {
    audit.resetAuditLog();
    resetStub();
    const accepted = audit.logEvent({
        category: "command",
        action: "/ping",
        status: "ok",
        detail: "latency 42ms",
        actorId: "1",
        actorTag: "tester#0001",
        guildId: "2",
        guildName: "Plutonium",
        channelId: "3",
        durationMs: 12.6,
    });
    equal(accepted, true, "the event was accepted");
    const status = await audit.flush();
    equal(status.written, 1, "one write landed");
    equal(requests.length, 1, "exactly one request");
    const [request] = requests;
    equal(request.method, "PATCH", "method");
    assert(request.url.startsWith(`${COLLECTION_URL}/`), `wrote outside botLogs: ${request.url}`);
    assert(request.url.includes("updateMask.fieldPaths=category"), "the update mask names the fields");
    const fields = request.body.fields;
    equal(fields.category.stringValue, "command", "category");
    equal(fields.action.stringValue, "/ping", "action");
    equal(fields.actorId.stringValue, "1", "actor");
    equal(fields.guildName.stringValue, "Plutonium", "guild");
    equal(fields.durationMs.integerValue, "13", "duration is rounded");
    assert(fields.expireAt.timestampValue, "expireAt is a real timestamp, which is what a TTL policy needs");
    const age = Date.parse(fields.expireAt.timestampValue) - Number(fields.at.integerValue);
    assert(age > 29 * 86_400_000 && age < 31 * 86_400_000, `the TTL is ~30 days out: ${age}`);
});

test("an unknown status is stored as ok, and details are clipped", async () => {
    audit.resetAuditLog();
    resetStub();
    audit.logEvent({ category: "system", action: "x", status: "banana", detail: "d".repeat(900) });
    await audit.flush();
    const fields = requests[0].body.fields;
    equal(fields.status.stringValue, "ok", "status");
    assert(fields.detail.stringValue.length <= 500, "detail was clipped");
});

test("a failed write is counted and never thrown", async () => {
    audit.resetAuditLog();
    resetStub(() => ({ status: 500, body: { error: { status: "INTERNAL" } } }));
    audit.logEvent({ category: "system", action: "boom" });
    const status = await audit.flush();
    equal(status.written, 0, "nothing was written");
    equal(status.failed, 1, "the failure was counted");
    equal(status.lastError, 500, "the error was kept");
});

test("an event with no optional fields writes only what it has", async () => {
    audit.resetAuditLog();
    resetStub();
    audit.logEvent({ category: "system", action: "minimal" });
    await audit.flush();
    const fields = requests[0].body.fields;
    equal(fields.action.stringValue, "minimal", "action");
    equal(fields.actorId, undefined, "no actor field");
    equal(fields.detail, undefined, "no detail field");
});

// --- reads ------------------------------------------------------------------
// A document exactly as the Firestore REST list method returns it: a name, and
// typed fields. listDocuments decodes those into plain values.
function stored(at, overrides = {}) {
    const id = audit.documentId(at, "aa");
    const fields = {
        at: { integerValue: String(at) },
        category: { stringValue: overrides.category ?? "command" },
        action: { stringValue: overrides.action ?? "/ping" },
        status: { stringValue: overrides.status ?? "ok" },
    };
    for (const [key, value] of Object.entries(overrides)) {
        if (key === "category" || key === "action" || key === "status")
            continue;
        fields[key] = { stringValue: String(value) };
    }
    return { name: `projects/${PROJECT}/databases/(default)/documents/botLogs/${id}`, fields };
}

test("readEntries returns newest first and stops at the requested count", async () => {
    const documents = [
        stored(1_000, { action: "/old" }),
        stored(3_000, { action: "/new" }),
        stored(2_000, { action: "/middle" }),
    ];
    resetStub(() => ({ status: 200, body: documentBody(documents) }));
    const result = await audit.readEntries({ want: 2 });
    equal(result.ok, true, "ok");
    equal(result.entries.length, 2, "two entries");
    equal(result.entries[0].action, "/new", "newest first");
    equal(result.entries[1].action, "/middle", "then the next one");
    equal(result.hasMore, true, "more remain");
});

test("readEntries filters in code and scans past non-matching entries", async () => {
    const documents = [
        stored(5_000, { action: "/want", category: "command" }),
        stored(4_000, { action: "presence.tick", category: "presence" }),
        stored(3_000, { action: "avatar.synced", category: "profile" }),
        stored(2_000, { action: "/want2", category: "command" }),
    ];
    resetStub(() => ({ status: 200, body: documentBody(documents) }));
    const result = await audit.readEntries({ want: 2, match: (entry) => entry.category === "command" });
    equal(result.entries.length, 2, "two matches");
    equal(result.entries[0].action, "/want", "first match");
    equal(result.entries[1].action, "/want2", "second match");
    equal(result.scanned, 4, "every document was looked at");
});

test("readEntries stops at the scan cap even when more matches were wanted", async () => {
    const documents = [stored(3_000, { action: "/a" }), stored(2_000, { action: "/b" }), stored(1_000, { action: "/c" })];
    resetStub(() => ({ status: 200, body: documentBody(documents) }));
    const result = await audit.readEntries({ want: 10, maxScan: 2 });
    equal(result.entries.length, 2, "only the scanned entries");
    equal(result.scanned, 2, "the cap held");
    equal(result.truncated, true, "and it is reported as truncated");
});

test("readEntries reports a storage failure instead of an empty log", async () => {
    resetStub(() => ({ status: 503, body: { error: { status: "UNAVAILABLE" } } }));
    const result = await audit.readEntries({ want: 5 });
    equal(result.ok, false, "not ok");
    equal(result.error, "storage", "storage error");
});

test("an entry without a timestamp is ignored rather than crashing the read", async () => {
    resetStub(() => ({
        status: 200,
        body: documentBody([
            { name: `projects/${PROJECT}/databases/(default)/documents/botLogs/broken`, fields: { action: { stringValue: "broken" } } },
            stored(1_000),
        ]),
    }));
    const result = await audit.readEntries({ want: 5 });
    equal(result.entries.length, 1, "only the valid entry");
});

test("statusIcon maps every status", () => {
    equal(audit.statusIcon("ok"), "✅", "ok");
    equal(audit.statusIcon("error"), "❌", "error");
    equal(audit.statusIcon("denied"), "⛔", "denied");
    equal(audit.statusIcon("skipped"), "⏭️", "skipped");
});

// --- /logs ------------------------------------------------------------------
function fakeInteraction(options = {}) {
    const replies = [];
    return {
        replies,
        options: {
            getFocused: () => options.focused ?? "",
            getString: () => options.category ?? null,
            getUser: () => options.user ?? null,
            getInteger: (name) => (name === "page" ? options.page ?? null : options.limit ?? null),
        },
        async deferReply(payload) {
            replies.push({ kind: "defer", payload });
        },
        async reply(payload) {
            replies.push({ kind: "reply", payload });
        },
        async editReply(payload) {
            replies.push({ kind: "edit", payload });
        },
        async respond(choices) {
            replies.push({ kind: "autocomplete", choices });
        },
    };
}

test("/logs renders the newest entries in an embed", async () => {
    resetStub(() => ({
        status: 200,
        body: documentBody([
            stored(3_000, { action: "/ping", detail: "latency 42ms", actorTag: "tester#0001" }),
            stored(2_000, { action: "/help", category: "command" }),
        ]),
    }));
    const interaction = fakeInteraction();
    await logsCommand.execute(interaction);
    const deferred = interaction.replies[0];
    equal(deferred.kind, "defer", "the reply is deferred first");
    equal(deferred.payload.flags, 64, "and it is ephemeral");
    const edit = interaction.replies[1];
    const embed = edit.payload.embeds[0].data;
    assert(embed.title.includes("Recent activity"), `title: ${embed.title}`);
    assert(embed.description.includes("**/ping**"), "the newest action is listed");
    assert(embed.description.includes("**/help**"), "and the older one");
    assert(embed.description.includes("tester#0001"), "the actor is named");
    assert(embed.footer.text.includes("Page 1"), `footer: ${embed.footer.text}`);
});

test("/logs applies the category and user filters", async () => {
    resetStub(() => ({
        status: 200,
        body: documentBody([
            stored(4_000, { action: "/want", actorId: "7", actorTag: "alice#0001" }),
            stored(3_000, { action: "/other", actorId: "8", actorTag: "bob#0002" }),
        ]),
    }));
    const interaction = fakeInteraction({ category: "command", user: { id: "7", tag: "alice#0001" } });
    await logsCommand.execute(interaction);
    const embed = interaction.replies[1].payload.embeds[0].data;
    assert(embed.description.includes("**/want**"), "the matching entry");
    assert(!embed.description.includes("**/other**"), "the other member's entry is filtered out");
    assert(embed.footer.text.includes("member: alice#0001"), `footer: ${embed.footer.text}`);
});

test("/logs says so when the log is empty, and when a filter matches nothing", async () => {
    resetStub(() => ({ status: 200, body: documentBody([]) }));
    const empty = fakeInteraction();
    await logsCommand.execute(empty);
    assert(empty.replies[1].payload.content.includes("Nothing has been logged yet"), empty.replies[1].payload.content);

    const filtered = fakeInteraction({ category: "welcome" });
    await logsCommand.execute(filtered);
    assert(filtered.replies[1].payload.content.includes("matches that filter"), filtered.replies[1].payload.content);
});

test("/logs reports unreachable storage instead of an empty page", async () => {
    resetStub(() => ({ status: 500, body: { error: { status: "INTERNAL" } } }));
    const interaction = fakeInteraction();
    await logsCommand.execute(interaction);
    const reply = interaction.replies[1].payload.content;
    assert(reply.includes("couldn't read the audit log"), reply);
});

test("/logs autocomplete offers the known categories", async () => {
    const interaction = fakeInteraction({ focused: "ver" });
    await logsCommand.autocomplete(interaction);
    const choices = interaction.replies[0].choices;
    assert(choices.some((choice) => choice.value === "verify"), "verify is offered");
    assert(choices.every((choice) => choice.value.includes("ver")), "everything else is filtered out");
});

async function main() {
    console.log("Audit log smoke checks\n");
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
