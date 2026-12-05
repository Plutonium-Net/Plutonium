"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FEEDBACK_TYPES = void 0;
exports.listTypes = listTypes;
exports.getType = getType;
exports.makeReference = makeReference;
exports.threadName = threadName;
exports.normalizeSubmission = normalizeSubmission;
exports.buildEmbed = buildEmbed;
exports.renderReportText = renderReportText;
const TYPE_LIST = [
    {
        id: "bug",
        label: "Bug report",
        emoji: "🐞",
        color: 0xe8175d,
        blurb: "Something is broken, slow, crashes, or behaves unexpectedly.",
        extras: [
            { id: "kind", label: "What is happening", kind: "select", required: true, options: ["it is broken or wrong", "it is slow or laggy", "it crashes", "it looks wrong", "other"] },
            { id: "severity", label: "Severity", kind: "select", required: true, options: ["cosmetic", "minor", "major", "critical", "breaks my account"] },
            { id: "area", label: "Area", kind: "select", options: ["browsing engine", "games", "cloud gaming", "media / streaming", "AI (Stelena)", "virtual machines", "accounts", "home screen", "other"] },
            { id: "reproducible", label: "Happens every time", kind: "select", options: ["yes", "no", "only sometimes"] },
            { id: "steps", label: "Steps to reproduce", kind: "textarea", maxLength: 2500, placeholder: "1. Open… 2. Click… 3. See…" },
            { id: "expected", label: "Expected behaviour", kind: "text", maxLength: 600 },
            { id: "actual", label: "Actual behaviour", kind: "text", maxLength: 600 },
            { id: "symptom", label: "If it is slow, what is slow", kind: "select", options: ["page load", "input lag", "frame rate", "video playback", "downloads", "startup", "other"] },
            { id: "measurements", label: "Timings, if you have them", kind: "text", maxLength: 500, placeholder: "e.g. 12s to first paint on a 100 Mbps line" },
            { id: "startedWhen", label: "Started happening", kind: "select", options: ["today", "this week", "this month", "after an update", "always"] },
            { id: "region", label: "Your region", kind: "text", maxLength: 120 },
            { id: "evidence", label: "Screenshot / link", kind: "url", maxLength: 500 },
        ],
    },
    {
        id: "feature",
        label: "Feature request",
        emoji: "💡",
        color: 0x7ab3f8,
        blurb: "An idea, integration, or improvement you would like to see.",
        extras: [
            { id: "problem", label: "Problem it solves", kind: "textarea", required: true, maxLength: 2000 },
            { id: "area", label: "Area", kind: "select", options: ["browsing engine", "games", "cloud gaming", "media / streaming", "AI (Stelena)", "virtual machines", "accounts", "home screen", "site-wide", "other"] },
            { id: "priority", label: "How much would this help", kind: "select", options: ["nice to have", "would use it weekly", "would use it daily", "blocking me"] },
            { id: "alternatives", label: "Alternatives you tried", kind: "text", maxLength: 600 },
        ],
    },
    {
        id: "account",
        label: "Account",
        emoji: "👤",
        color: 0xc49de8,
        blurb: "Sign-in, profile changes, deletion, or billing.",
        extras: [
            { id: "issue", label: "What do you need", kind: "select", required: true, options: ["can't sign in", "sign-in link / reset broken", "change or unlink a sign-in method", "profile data wrong", "export my data", "delete my account", "billing or donation", "other"] },
            { id: "accountEmail", label: "Account email", kind: "text", required: true, maxLength: 254 },
            { id: "since", label: "When did it start", kind: "text", maxLength: 120 },
        ],
    },
    {
        id: "abuse",
        label: "Report abuse or content",
        emoji: "🚨",
        color: 0xf28b82,
        blurb: "Harassment, malicious content, phishing, or illegal material.",
        extras: [
            { id: "abuseType", label: "Type of abuse", kind: "select", required: true, options: ["harassment or threats", "hate or extremism", "sexual content involving minors", "non-consensual intimate imagery", "malware, phishing or scams", "spam or ban evasion", "copyright or impersonation", "other"] },
            { id: "location", label: "Where it is", kind: "text", required: true, maxLength: 500, placeholder: "URL, game id, profile, or Discord message link" },
            { id: "evidence", label: "Evidence link", kind: "url", maxLength: 500 },
            { id: "urgent", label: "Immediate risk to a person", kind: "checkbox" },
            { id: "relationship", label: "Your relationship to it", kind: "select", options: ["I am the target", "I am a bystander", "I am a parent or guardian", "staff or moderator", "other"] },
        ],
    },
    {
        id: "dmca",
        label: "Copyright / DMCA",
        emoji: "⚖️",
        color: 0xfba865,
        blurb: "Takedown notice or counter-notice under the DMCA.",
        legal: true,
        extras: [
            { id: "noticeKind", label: "This is a", kind: "select", required: true, options: ["takedown notice", "counter-notice"] },
            { id: "legalName", label: "Full legal name", kind: "text", required: true, maxLength: 160 },
            { id: "organisation", label: "Organisation (if any)", kind: "text", maxLength: 160 },
            { id: "postalAddress", label: "Postal address", kind: "textarea", required: true, maxLength: 600 },
            { id: "phone", label: "Telephone", kind: "text", required: true, maxLength: 40 },
            { id: "workTitle", label: "Copyrighted work", kind: "text", required: true, maxLength: 300, placeholder: "Title, author, registration number if you have one" },
            { id: "workDescription", label: "Description of the work", kind: "textarea", required: true, maxLength: 1500 },
            { id: "infringingUrls", label: "Infringing material: exact URLs", kind: "textarea", required: true, maxLength: 2500, placeholder: "One URL per line" },
            { id: "goodFaith", label: "Good-faith statement", kind: "checkbox", required: true, description: "I have a good-faith belief that the use described is not authorised by the copyright owner, its agent, or the law." },
            { id: "accuracy", label: "Accuracy statement", kind: "checkbox", required: true, description: "I swear, under penalty of perjury, that the information in this notice is accurate and that I am the owner or am authorised to act on the owner's behalf." },
            { id: "signature", label: "Electronic signature", kind: "text", required: true, maxLength: 160, placeholder: "Type your full legal name" },
        ],
    },
    {
        id: "other",
        label: "Something else",
        emoji: "✉️",
        color: 0xa0a0a0,
        blurb: "Partnerships, press, questions, or general feedback.",
        extras: [
            { id: "topic", label: "Topic", kind: "select", options: ["partnership", "press or media", "job or volunteer", "question", "compliment", "complaint", "other"] },
            { id: "organisation", label: "Organisation", kind: "text", maxLength: 160 },
        ],
    },
];

function indexTypes() {
    const out = {};
    for (const entry of TYPE_LIST)
        out[entry.id] = entry;
    return out;
}
const FEEDBACK_TYPES = indexTypes();
exports.FEEDBACK_TYPES = FEEDBACK_TYPES;
const TYPE_IDS = TYPE_LIST.map((entry) => entry.id);
const DETAIL_BUDGET = 1500;
const FIELD_BUDGET = 3200;
const VALUE_DISPLAY_CAP = 220;
const DIAGNOSTICS_DISPLAY_CAP = 700;
const RESERVED_FOR_DIAGNOSTICS = 780;
const LIMITS = {
    summary: { min: 3, max: 200 },
    details: { min: 10, max: 6000 },
    name: { max: 120 },
    email: { max: 254 },
    payloadBytes: 48 * 1024,
    diagnostics: 1600,
};
function listTypes() {
    return TYPE_LIST.map((entry) => ({
        id: entry.id,
        label: entry.label,
        emoji: entry.emoji,
        blurb: entry.blurb,
        extras: entry.extras.map((extra) => ({
            id: extra.id,
            label: extra.label,
            kind: extra.kind,
            required: extra.required === true,
            options: extra.options ?? null,
        })),
    }));
}
function getType(id) {
    return typeof id === "string" ? FEEDBACK_TYPES[id] ?? null : null;
}
function makeReference() {
    const stamp = Date.now().toString(36).toUpperCase();
    const salt = Math.floor(Math.random() * 1296)
        .toString(36)
        .toUpperCase()
        .padStart(2, "0");
    return `PLU-FB-${stamp}${salt}`;
}
function threadName(submission) {
    const type = getType(submission.type);
    const prefix = type ? `${type.emoji} ${type.label}` : "Feedback";
    return clip(`${prefix} · ${submission.summary}`, 100);
}
function clip(value, max) {
    const text = typeof value === "string" ? value : value == null ? "" : String(value);
    return text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text;
}
function asString(value) {
    return typeof value === "string" ? value : "";
}
function collapse(value) {
    return asString(value).replace(/\s+/g, " ").trim();
}
function scrub(value) {
    return asString(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function normalizeSubmission(raw, options) {
    const errors = [];
    const input = raw && typeof raw === "object" ? raw : {};
    const type = getType(input.type);
    if (!type) {
        return {
            ok: false,
            errors: [{ field: "type", message: `Unknown category "${clip(input.type, 40)}".` }],
        };
    }
    const summary = collapse(scrub(input.summary));
    if (summary.length < LIMITS.summary.min || summary.length > LIMITS.summary.max) {
        errors.push({ field: "summary", message: `Give a one-line summary between ${LIMITS.summary.min} and ${LIMITS.summary.max} characters.` });
    }
    const details = scrub(input.details).replace(/\r\n/g, "\n").trim();
    if (details.length < LIMITS.details.min) {
        errors.push({ field: "details", message: `Please describe it in at least ${LIMITS.details.min} characters.` });
    }
    else if (details.length > LIMITS.details.max) {
        errors.push({ field: "details", message: `Keep the description under ${LIMITS.details.max} characters; attach a link for anything longer.` });
    }
    const anonymous = input.anonymous === true;
    const email = collapse(scrub(input.email)).toLowerCase();
    if (email.length > LIMITS.email.max) {
        errors.push({ field: "email", message: "That email address is too long." });
    }
    else if (email && !EMAIL_RE.test(email)) {
        errors.push({ field: "email", message: "That does not look like a valid email address." });
    }
    else if (!email && !anonymous && options?.identityVerified !== true) {
        errors.push({ field: "email", message: "Add a contact email or tick “send anonymously”." });
    }
    const name = collapse(scrub(input.name));
    if (name.length > LIMITS.name.max) {
        errors.push({ field: "name", message: `Keep your name under ${LIMITS.name.max} characters.` });
    }
    if (input.consent !== true) {
        errors.push({ field: "consent", message: "Please confirm you agree to the privacy policy to send this." });
    }
    if (collapse(scrub(input.website))) {
        return { ok: false, spam: true, errors: [{ field: "website", message: "Rejected." }] };
    }
    const source = input.fields && typeof input.fields === "object" ? input.fields : {};
    const fields = {};
    for (const extra of type.extras) {
        const rawValue = source[extra.id];
        if (extra.kind === "checkbox") {
            const checked = rawValue === true || rawValue === "true" || rawValue === "on";
            if (extra.required && !checked) {
                errors.push({ field: extra.id, message: `“${extra.label}” is required.` });
                continue;
            }
            if (checked)
                fields[extra.id] = true;
            continue;
        }
        const value = extra.kind === "textarea"
            ? scrub(rawValue).replace(/\r\n/g, "\n").trim()
            : collapse(scrub(rawValue));
        if (!value) {
            if (extra.required)
                errors.push({ field: extra.id, message: `“${extra.label}” is required.` });
            continue;
        }
        if (extra.kind === "select" && !(extra.options ?? []).includes(value)) {
            errors.push({ field: extra.id, message: `“${value}” is not a valid choice for “${extra.label}”.` });
            continue;
        }
        if (extra.kind === "url" && !/^https?:\/\/\S+$/i.test(value)) {
            errors.push({ field: extra.id, message: `“${extra.label}” must be a full http(s) link.` });
            continue;
        }
        const max = extra.maxLength ?? 500;
        if (value.length > max) {
            errors.push({ field: extra.id, message: `“${extra.label}” must be under ${max} characters.` });
            continue;
        }
        fields[extra.id] = value;
    }
    if (errors.length > 0)
        return { ok: false, errors };
    return {
        ok: true,
        value: {
            type: type.id,
            summary,
            details,
            email: email || null,
            name: name || null,
            anonymous,
            fields,
            diagnostics: normalizeDiagnostics(input.diagnostics),
            openedAt: Number.isFinite(Number(input.openedAt)) ? Number(input.openedAt) : null,
        },
    };
}
function normalizeDiagnostics(raw) {
    const source = raw && typeof raw === "object" ? raw : {};
    const out = {};
    for (const key of ["url", "referrer", "engine", "relay", "build", "viewport", "platform", "language", "timezone", "online", "theme"]) {
        const value = collapse(scrub(source[key]));
        if (value)
            out[key] = clip(value, 200);
    }
    return out;
}
function escapeTicks(value) {
    return value.replace(/`/g, "ˋ");
}
function renderReportText(submission, identity, reference) {
    const type = getType(submission.type) ?? TYPE_LIST[TYPE_LIST.length - 1];
    const lines = [
        `${reference}: ${type.label}`,
        `received   ${identity.receivedAt ?? new Date().toISOString()}`,
        `summary    ${submission.summary}`,
    ];
    if (identity.verified) {
        lines.push(`reporter   VERIFIED account ${identity.email ?? "(no email on token)"}`);
        lines.push(`uid        ${identity.uid ?? "unknown"}`);
    }
    else if (submission.anonymous && !submission.email) {
        lines.push("reporter   anonymous (no contact given)");
    }
    else {
        lines.push(`reporter   guest, email not verified${submission.anonymous ? " (asked to stay anonymous)" : ""}`);
    }
    if (submission.email)
        lines.push(`contact    ${submission.email}`);
    if (submission.name)
        lines.push(`name       ${submission.name}`);
    lines.push("", "--- description ---", submission.details, "");
    for (const extra of type.extras) {
        const value = submission.fields[extra.id];
        if (value === undefined || value === "" || value === false)
            continue;
        lines.push(`--- ${extra.label} ---`);
        lines.push(value === true ? `Acknowledged: ${extra.description ?? "yes"}` : String(value));
        lines.push("");
    }
    lines.push("--- diagnostics ---");
    const diagnostics = submission.diagnostics ?? {};
    for (const key of Object.keys(diagnostics).sort())
        lines.push(`${key.padEnd(10)} ${diagnostics[key]}`);
    for (const key of ["ip", "userAgent", "origin", "receivedAt"]) {
        if (identity[key])
            lines.push(`${key.padEnd(10)} ${identity[key]}`);
    }
    return `${lines.join("\n")}\n`;
}
function buildEmbed(submission, identity, reference) {
    const type = getType(submission.type) ?? TYPE_LIST[TYPE_LIST.length - 1];
    const details = submission.details;
    const description = details.length > DETAIL_BUDGET
        ? `${details.slice(0, DETAIL_BUDGET - 60)}\n\n⋯ full report attached as ${reference}.txt`
        : details;
    const fields = [];
    const answerBudget = FIELD_BUDGET - RESERVED_FOR_DIAGNOSTICS;
    let used = 0;
    const push = (name, value, cap, always) => {
        if (!value)
            return;
        const clipped = escapeTicks(clip(String(value), cap ?? VALUE_DISPLAY_CAP));
        if (!always && used + name.length + clipped.length > answerBudget)
            return;
        used += name.length + clipped.length;
        fields.push({ name, value: clipped, inline: false });
    };
    if (identity.verified) {
        const who = [identity.displayName, identity.email].filter(Boolean).join(" · ");
        push("Reporter", `✅ Verified account: ${who || "no profile name"}\n\`${identity.uid ?? "unknown uid"}\``);
    }
    else if (submission.anonymous && !submission.email) {
        push("Reporter", "🕶️ Anonymous (no contact given)");
    }
    else if (submission.anonymous) {
        push("Reporter", `🕶️ Sent anonymously, contact shared\n${submission.email}`);
    }
    else {
        push("Reporter", `Guest, email not verified\n${submission.email}`);
    }
    if (submission.name)
        push("Name given", submission.name);
    if (identity.verified && submission.email && submission.email !== identity.email)
        push("Preferred contact", submission.email);
    for (const extra of type.extras) {
        const value = submission.fields[extra.id];
        if (value === undefined || value === "" || value === false)
            continue;
        if (extra.kind === "checkbox") {
            push(extra.label, value === true ? `Acknowledged ✓${extra.description ? `: ${extra.description}` : ""}` : "No");
        }
        else
            push(extra.label, value);
    }
    const diagnostics = submission.diagnostics ?? {};
    const lines = [];
    if (diagnostics.url)
        lines.push(`page    ${diagnostics.url}`);
    if (diagnostics.engine || diagnostics.relay)
        lines.push(`engine  ${[diagnostics.engine, diagnostics.relay].filter(Boolean).join(" · ")}`);
    if (diagnostics.build)
        lines.push(`build   ${diagnostics.build}`);
    if (diagnostics.viewport || diagnostics.platform)
        lines.push(`client  ${[diagnostics.platform, diagnostics.viewport].filter(Boolean).join(" · ")}`);
    if (diagnostics.language || diagnostics.timezone)
        lines.push(`locale  ${[diagnostics.language, diagnostics.timezone].filter(Boolean).join(" · ")}`);
    if (diagnostics.online)
        lines.push(`network ${diagnostics.online}`);
    if (identity.receivedAt && submission.openedAt) {
        const elapsed = Date.parse(identity.receivedAt) - submission.openedAt;
        if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < 24 * 60 * 60 * 1000) {
            lines.push(`filled  in ${Math.round(elapsed / 1000)}s`);
        }
    }
    if (identity.ip)
        lines.push(`ip      ${identity.ip}`);
    if (identity.userAgent)
        lines.push(`ua      ${clip(identity.userAgent, 240)}`);
    if (identity.origin)
        lines.push(`origin  ${identity.origin}`);
    if (identity.receivedAt)
        lines.push(`at      ${identity.receivedAt}`);
    push("Diagnostics", lines.length > 0 ? `\`\`\`\n${lines.join("\n")}\n\`\`\`` : "(none supplied)", DIAGNOSTICS_DISPLAY_CAP, true);
    if (type.legal) {
        push("Handling note", "This is a statutory notice. Preserve the original submission verbatim and route it to whoever owns legal requests; do not act on it from the channel alone.");
    }
    return {
        title: `${type.emoji} ${type.label}: ${escapeTicks(clip(submission.summary, 200))}`,
        description: description ? escapeTicks(description) : null,
        color: type.color,
        fields,
        footer: { text: `${reference} · submitted via plutoniumnet.work` },
        timestamp: new Date().toISOString(),
    };
}
