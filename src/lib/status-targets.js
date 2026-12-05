"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseTargetJson = parseTargetJson;
exports.normalizeTargets = normalizeTargets;
function slug(value, fallback) {
    const text = String(value ?? "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    return text || fallback;
}
function toNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
}
function normalizeTarget(raw, index, options) {
    if (typeof raw === "string") {
        return normalizeTarget({ url: raw }, index, options);
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
        return undefined;
    const url = String(raw.url ?? raw.href ?? "").trim();
    if (!/^https?:\/\/\S+$/i.test(url)) {
        const message = `[status] Skipping a target without a usable http(s) url: ${JSON.stringify(raw).slice(0, 140)}`;
        if (options?.onProblem)
            options.onProblem(message);
        else
            console.warn(message);
        return undefined;
    }
    const name = String(raw.name ?? raw.label ?? "").trim() || url;
    const group = String(raw.group ?? "Status").trim() || "Status";
    const slowMs = toNumber(raw.slowMs ?? raw.slow);
    const timeoutMs = toNumber(raw.timeoutMs ?? raw.timeout);
    return {
        id: slug(raw.id ?? name, `target-${index + 1}`),
        name,
        group,
        url,
        slowMs: slowMs !== undefined && slowMs > 0 ? slowMs : undefined,
        timeoutMs: timeoutMs !== undefined && timeoutMs > 0 ? timeoutMs : undefined,
    };
}
function normalizeTargets(raw, options) {
    if (!Array.isArray(raw))
        return [];
    const seen = new Set();
    const targets = [];
    raw.forEach((entry, index) => {
        const target = normalizeTarget(entry, index, options);
        if (!target)
            return;
        if (seen.has(target.id))
            target.id = `${target.id}-${index + 1}`;
        seen.add(target.id);
        targets.push(target);
    });
    return targets;
}
function parseTargetJson(text, options) {
    const source = options?.source ?? "the target list";
    const complain = (message) => {
        if (options?.onProblem)
            options.onProblem(message);
        else
            console.warn(message);
    };
    const cleaned = String(text ?? "").replace(/^\uFEFF/, "").trim();
    if (!cleaned) {
        complain(`[status] ${source} is empty.`);
        return [];
    }
    let parsed;
    try {
        parsed = JSON.parse(cleaned);
    }
    catch (err) {
        complain(`[status] ${source} is not valid JSON: ${err?.message ?? err}`);
        return [];
    }
    const raw = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.targets) ? parsed.targets : parsed && typeof parsed === "object" && (parsed.url || parsed.href) ? [parsed] : [];
    if (raw.length === 0) {
        complain(`[status] ${source} lists no targets. Expected an array of urls, or {\"targets\": [...]}.`);
        return [];
    }
    const targets = normalizeTargets(raw, options);
    if (targets.length === 0)
        complain(`[status] ${source} contained ${raw.length} entry(s) but none was a usable url.`);
    return targets;
}
