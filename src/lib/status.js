"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MIN_INTERVAL_MS = void 0;
exports.levelFor = levelFor;
exports.summarize = summarize;
exports.describeResult = describeResult;
exports.checkTarget = checkTarget;
exports.runTargets = runTargets;
exports.loadTargetsFromJson = loadTargetsFromJson;
exports.statusSnapshot = statusSnapshot;
exports.simulateResults = simulateResults;
exports.simulationSnapshot = simulationSnapshot;
exports.startStatusSimulation = startStatusSimulation;
exports.endStatusSimulation = endStatusSimulation;
exports.startStatusMonitor = startStatusMonitor;
exports.checkStatusOnDemand = checkStatusOnDemand;
const fs = require("node:fs");
const path = require("node:path");
const discord_js_1 = require("discord.js");
const config_1 = require("./config");
const status_targets_1 = require("./status-targets");
const audit = require("./audit-log");
const MIN_INTERVAL_MS = 15_000;
exports.MIN_INTERVAL_MS = MIN_INTERVAL_MS;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_SLOW_MS = 2_500;
const LIST_TIMEOUT_MS = 8_000;
const SERVER_ERROR = 500;
const SIMULATION_MS = 60 * 1000;
const SIMULATION_LEVELS = ["operational", "partial", "down"];
const SIMULATION_LABELS = {
    operational: "fully operational",
    partial: "partially operational",
    down: "down",
};
const USER_AGENT = "Stelena-Status/1.0 (+https://plutoniumnet.work)";
const STATUS_EMOJI = {
    operational: "🟢",
    partial: "🟠",
    major: "🔴",
};
const RESULT_EMOJI = { up: "🟢", slow: "🟠", down: "🔴" };
const STATUS_COLORS = { operational: 0x2ecc71, partial: 0xe67e22, major: 0xe74c3c };
const STATUS_LABELS = {
    operational: "All systems operational",
    partial: "Partially degraded",
    major: "Major outage",
};
const STATUS_NOTES = {
    operational: "Everything we watch is answering normally.",
    partial: "Some checks are failing or slow. The site is still usable.",
    major: "More than half of the checks are failing. Expect the site to be broken.",
};
function levelFor(totals) {
    if (!totals || totals.total === 0)
        return "unknown";
    if (totals.down * 2 > totals.total)
        return "major";
    if (totals.down === 0 && totals.slow === 0)
        return "operational";
    return "partial";
}
function summarize(results) {
    const totals = { total: results.length, up: 0, slow: 0, down: 0 };
    for (const result of results) {
        totals[result.status] += 1;
    }
    const level = levelFor(totals);
    if (level === "unknown") {
        return { totals, level, label: "Waiting for the first check", emoji: "⚪", color: 0x95a5a6, note: "" };
    }
    return {
        totals,
        level,
        label: STATUS_LABELS[level],
        emoji: STATUS_EMOJI[level],
        color: STATUS_COLORS[level],
        note: STATUS_NOTES[level],
    };
}
function millis(ms) {
    if (ms >= 1000)
        return `${(ms / 1000).toFixed(1)}s`;
    return `${ms}ms`;
}
function describeResult(result) {
    if (result.status === "down")
        return result.error ?? "unreachable";
    if (result.status === "slow")
        return `${millis(result.ms)} · slow`;
    return millis(result.ms);
}
function simulateResults(targets, level) {
    const total = targets.length;
    const maxDown = Math.floor(total / 2);
    const downCount = level === "down"
        ? maxDown + 1
        : level === "partial"
            ? Math.min(maxDown, Math.max(1, Math.round(total / 5)))
            : 0;
    const step = downCount > 0 ? total / downCount : 0;
    const failing = new Set();
    for (let index = 0; index < downCount; index += 1)
        failing.add(Math.min(total - 1, Math.floor(index * step)));
    const slowOnly = level === "partial" && failing.size === 0 && total > 0;
    const checkedAt = new Date().toISOString();
    return targets.map((target, index) => {
        const down = failing.has(index);
        const slow = slowOnly && index === 0;
        return {
            id: target.id,
            name: target.name,
            group: target.group,
            url: target.url,
            status: down ? "down" : slow ? "slow" : "up",
            httpStatus: down ? 503 : 200,
            error: down ? "simulated: HTTP 503" : null,
            ms: down ? 0 : slow ? 3200 : 90 + ((index * 37) % 180),
            checkedAt,
        };
    });
}
function failureReason(err, timeoutMs) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError")
        return `no answer within ${Math.round(timeoutMs / 1000)}s`;
    const code = err?.cause?.code ?? err?.code;
    return code ? `unreachable (${code})` : "unreachable";
}
async function checkTarget(target, options) {
    const started = Date.now();
    const timeoutMs = target.timeoutMs ?? options.timeoutMs;
    const slowMs = target.slowMs ?? options.slowMs;
    const base = { id: target.id, name: target.name, group: target.group, url: target.url };
    const finish = (status, httpStatus, error, ms) => ({
        ...base,
        status,
        httpStatus,
        error: error ?? null,
        ms,
        checkedAt: new Date().toISOString(),
    });
    let response;
    try {
        response = await fetch(target.url, {
            method: "GET",
            redirect: "follow",
            signal: AbortSignal.timeout(timeoutMs),
            headers: { "user-agent": USER_AGENT, "cache-control": "no-cache", pragma: "no-cache" },
        });
    }
    catch (err) {
        return finish("down", null, failureReason(err, timeoutMs), Date.now() - started);
    }
    const ms = Date.now() - started;
    if (response.body && typeof response.body.cancel === "function") {
        response.body.cancel().catch(() => { });
    }
    if (response.status >= SERVER_ERROR) {
        return finish("down", response.status, `HTTP ${response.status}`, ms);
    }
    return finish(ms > slowMs ? "slow" : "up", response.status, null, ms);
}
async function runTargets(targets, options, concurrency = 6) {
    const done = [];
    let next = 0;
    const worker = async () => {
        for (;;) {
            const index = next;
            next += 1;
            const target = targets[index];
            if (!target)
                return;
            done.push([index, await checkTarget(target, options)]);
        }
    };
    const workers = [];
    for (let i = 0; i < Math.min(concurrency, targets.length); i += 1)
        workers.push(worker());
    await Promise.all(workers);
    done.sort((a, b) => a[0] - b[0]);
    return done.map(([, result]) => result);
}
function resolveFile(file) {
    return path.isAbsolute(file) ? file : path.resolve(__dirname, "..", "..", file);
}
function loadTargetsFromFile(file, problems) {
    const resolved = resolveFile(file);
    try {
        return (0, status_targets_1.parseTargetJson)(fs.readFileSync(resolved, "utf8"), {
            source: resolved,
            onProblem: (message) => problems.push(message),
        });
    }
    catch (err) {
        problems.push(`[status] Couldn't read the target list at ${resolved}: ${err?.message ?? err}`);
        return [];
    }
}
async function loadTargetsFromJson(url, problems) {
    const response = await fetch(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
        headers: { "user-agent": USER_AGENT, "cache-control": "no-cache" },
    });
    if (!response.ok)
        throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    return (0, status_targets_1.parseTargetJson)(text, {
        source: url,
        onProblem: (message) => problems.push(message),
    });
}
function intervalMs() {
    return Math.max(MIN_INTERVAL_MS, config_1.config.statusIntervalMs);
}
function options() {
    return { timeoutMs: config_1.config.statusTimeoutMs, slowMs: config_1.config.statusSlowMs };
}
let monitor = null;
let statusTimer = null;
let tickChain = Promise.resolve();
function activeSimulation() {
    if (!monitor?.simulation)
        return undefined;
    if (Date.now() < monitor.simulation.endsAt)
        return monitor.simulation;
    console.log(`[status] The simulated ${monitor.simulation.level} state has ended on its own; back to real checks.`);
    monitor.simulation = undefined;
    return undefined;
}
function simulationSnapshot() {
    const simulation = activeSimulation();
    if (!simulation)
        return null;
    return {
        level: simulation.level,
        label: SIMULATION_LABELS[simulation.level] ?? simulation.level,
        startedAt: simulation.startedAt,
        endsAt: new Date(simulation.endsAt).toISOString(),
        secondsLeft: Math.max(0, Math.round((simulation.endsAt - Date.now()) / 1000)),
        startedBy: simulation.by ?? null,
    };
}
function startStatusSimulation(client, level, userId) {
    if (!monitor || !config_1.config.statusEnabled)
        return { ok: false, error: "monitor_off" };
    if (!SIMULATION_LEVELS.includes(level))
        return { ok: false, error: "unknown_state" };
    if (monitor.targets.length === 0)
        return { ok: false, error: "no_targets" };
    const endsAt = Date.now() + SIMULATION_MS;
    monitor.simulation = { level, by: userId ?? null, startedAt: new Date().toISOString(), endsAt };
    if (monitor.simulationTimer)
        clearTimeout(monitor.simulationTimer);
    monitor.simulationTimer = setTimeout(() => {
        if (monitor)
            monitor.simulationTimer = null;
        if (!activeSimulation())
            statusTick(client, "simulation-timeout").catch((err) => console.error("[status] Couldn't end the simulation:", err));
    }, SIMULATION_MS);
    if (typeof monitor.simulationTimer.unref === "function")
        monitor.simulationTimer.unref();
    const simulated = simulateResults(monitor.targets, level);
    const summary = summarize(simulated);
    console.log(`[status] Simulating a ${level} state for ${Math.round(SIMULATION_MS / 1000)}s (${summary.totals.down} of ${summary.totals.total} shown down)${userId ? `, asked for by ${userId}` : ""}.`);
    audit.logEvent({
        category: "status",
        action: "status.simulation_started",
        detail: `Simulated a ${level} state for ${Math.round(SIMULATION_MS / 1000)}s`,
        actorId: userId ?? null,
    });
    statusTick(client, "simulation").catch((err) => console.error("[status] Couldn't refresh the results for the simulation:", err));
    return {
        ok: true,
        level,
        label: SIMULATION_LABELS[level],
        endsAt,
        seconds: Math.round(SIMULATION_MS / 1000),
        simulatedDown: summary.totals.down,
        simulatedLevel: summary.level,
        totals: summary.totals,
        real: summarize([...monitor.results.values()]).totals,
    };
}
function endStatusSimulation(client) {
    if (!monitor || !config_1.config.statusEnabled)
        return { ok: false, error: "monitor_off" };
    if (monitor.simulationTimer) {
        clearTimeout(monitor.simulationTimer);
        monitor.simulationTimer = null;
    }
    const was = activeSimulation();
    if (!was)
        return { ok: true, wasActive: false };
    monitor.simulation = undefined;
    console.log(`[status] The simulated ${was.level} state was stopped${was.by ? ` (${was.by})` : ""}; the API is reporting real results again.`);
    audit.logEvent({
        category: "status",
        action: "status.simulation_ended",
        detail: `Simulated ${was.level} state stopped`,
        actorId: was.by ?? null,
    });
    statusTick(client, "simulation-ended").catch((err) => console.error("[status] Couldn't end the simulation:", err));
    return { ok: true, wasActive: true, level: was.level, label: SIMULATION_LABELS[was.level] ?? was.level, startedBy: was.by ?? null };
}
function statusSnapshot() {
    if (!monitor || monitor.results.size === 0)
        return null;
    const results = [...monitor.results.values()];
    const summary = summarize(results);
    return {
        level: summary.level,
        label: summary.label,
        emoji: summary.emoji,
        updatedAt: monitor.updatedAt,
        startedAt: monitor.startedAt,
        checkSeconds: Math.round(intervalMs() / 1000),
        nextCheckAt: monitor.nextCheckAt ? new Date(monitor.nextCheckAt).toISOString() : null,
        secondsUntilNextCheck: monitor.nextCheckAt ? Math.max(0, Math.round((monitor.nextCheckAt - Date.now()) / 1000)) : null,
        totals: summary.totals,
        sources: monitor.sources,
        simulation: simulationSnapshot(),
        targets: results.map((result) => {
            const counters = monitor.counters.get(result.id);
            const checks = counters?.checks ?? 0;
            return {
                id: result.id,
                name: result.name,
                group: result.group,
                url: result.url,
                status: result.status,
                httpStatus: result.httpStatus,
                responseMs: result.ms,
                error: result.error,
                checkedAt: result.checkedAt,
                checks,
                uptimePercent: checks > 0 ? Math.round((((counters.up + counters.slow) / checks) * 100 + Number.EPSILON) * 100) / 100 : null,
            };
        }),
    };
}
async function refreshTargets(trigger) {
    const url = (config_1.config.statusTargetsUrl ?? "").trim();
    const file = (config_1.config.statusTargetsFile ?? "").trim();
    const problems = [];
    let targets = [];
    let used = "";
    let reason = "";
    let urlOk = false;
    if (url) {
        try {
            targets = await loadTargetsFromJson(url, problems);
            urlOk = targets.length > 0;
            if (urlOk)
                used = url;
            else
                reason = problems[problems.length - 1] ?? "it listed no usable targets";
        }
        catch (err) {
            reason = err?.message ?? String(err);
            problems.push(`[status] Couldn't fetch the target list from ${url}: ${reason}`);
        }
    }
    if (targets.length === 0 && file) {
        targets = loadTargetsFromFile(file, problems);
        if (targets.length > 0)
            used = resolveFile(file);
    }
    if (targets.length === 0) {
        if (!monitor.listFailure) {
            monitor.listFailure = true;
            monitor.urlFailure = Boolean(url) && !urlOk;
            console.warn(`[status] No usable target list, so there is nothing to ping yet. ` +
                `${problems.slice(0, 2).join(" ")} ${monitor.targets.length > 0 ? `Keeping the ${monitor.targets.length} target(s) already loaded. ` : ""}Retrying on the next pass.`);
        }
        return monitor.targets;
    }
    if (monitor.listFailure) {
        console.log(`[status] The target list is available again: ${targets.length} target(s) from ${used}.`);
        monitor.listFailure = false;
        monitor.urlFailure = false;
    }
    if (url && !urlOk && !monitor.urlFailure) {
        monitor.urlFailure = true;
        console.warn(`[status] Couldn't use the target list at ${url} (${reason}); using ${used} instead.`);
    }
    else if (url && urlOk && monitor.urlFailure) {
        monitor.urlFailure = false;
        console.log(`[status] The target list at ${url} is answering again.`);
    }
    const changed = targets.length !== monitor.targets.length || targets.some((target, index) => target.id !== monitor.targets[index]?.id || target.url !== monitor.targets[index]?.url);
    monitor.targets = targets;
    monitor.sources = used;
    monitor.counters = new Map([...monitor.counters].filter(([id]) => targets.some((target) => target.id === id)));
    if (changed)
        console.log(`[status] ${targets.length} target(s) from ${used} (${trigger}).`);
    monitor.lastTargetRefreshAt = Date.now();
    return targets;
}
function noteTransitions(results) {
    for (const result of results) {
        const counters = monitor.counters.get(result.id);
        if (!counters) {
            monitor.counters.set(result.id, { checks: 1, up: result.status === "up" ? 1 : 0, slow: result.status === "slow" ? 1 : 0, down: result.status === "down" ? 1 : 0, status: result.status, since: result.checkedAt });
            continue;
        }
        counters.checks += 1;
        if (result.status === "up")
            counters.up += 1;
        else if (result.status === "slow")
            counters.slow += 1;
        else
            counters.down += 1;
        if (counters.status !== result.status) {
            const level = result.status === "down" ? console.error : console.log;
            level(`[status] ${result.name}: ${counters.status} → ${result.status}` +
                (result.status === "up" ? "" : ` (${describeResult(result)})`));
            counters.status = result.status;
            counters.since = result.checkedAt;
        }
    }
}
function statusTick(client, trigger) {
    const run = tickChain.then(() => runStatusTick(client, trigger));
    tickChain = run.then(() => undefined, () => undefined);
    return run;
}
async function runStatusTick(client, trigger) {
    if (!monitor || !client.isReady())
        return;
    if (Date.now() - monitor.lastTargetRefreshAt >= config_1.config.statusTargetsRefreshMs) {
        await refreshTargets("refresh");
    }
    const targets = monitor.targets;
    if (targets.length === 0)
        return;
    const results = await runTargets(targets, options());
    if (!client.isReady())
        return;
    const previousLevel = monitor.level;
    noteTransitions(results);
    const summary = summarize(results);
    monitor.results = new Map(results.map((result) => [result.id, result]));
    monitor.updatedAt = new Date().toISOString();
    monitor.level = summary.level;
    monitor.ticks += 1;
    audit.logEvent({
        category: "status",
        action: "status.pass",
        status: summary.level === "major" ? "error" : "ok",
        detail: `${trigger}: ${summary.totals.up} up, ${summary.totals.slow} slow, ${summary.totals.down} down of ${summary.totals.total} (${summary.level})`,
    });
    if (summary.level !== previousLevel) {
        const level = summary.level === "major" ? console.error : console.log;
        level(`[status] ${trigger}: ${summary.emoji} ${summary.label} (${summary.totals.down} down, ${summary.totals.slow} slow of ${summary.totals.total})`);
    }
    // The results live in `monitor` and are read straight off it by GET /status
    // and the live stream, so there is nothing to publish to Discord here.
    // Expiring a rehearsal at the pass boundary keeps it from outliving its
    // timer when nobody happens to be watching the API.
    activeSimulation();
}
function scheduleNextStatusTick(client, delayMs) {
    if (!monitor)
        return;
    if (statusTimer)
        clearTimeout(statusTimer);
    monitor.nextCheckAt = Date.now() + delayMs;
    statusTimer = setTimeout(() => {
        statusTimer = null;
        if (!monitor)
            return;
        // A pass is running now, so there is no scheduled next check until it
        // finishes and reschedules; report that as "no countdown" rather than 0.
        monitor.nextCheckAt = null;
        if (!client.isReady()) {
            scheduleNextStatusTick(client, intervalMs());
            return;
        }
        triggerStatusTick(client, "timer");
    }, delayMs);
    if (typeof statusTimer.unref === "function")
        statusTimer.unref();
}
function triggerStatusTick(client, trigger) {
    return statusTick(client, trigger)
        .catch((err) => console.error("[status] Check pass failed:", err))
        .finally(() => {
            if (monitor)
                scheduleNextStatusTick(client, intervalMs());
        });
}
function startStatusMonitor(client) {
    if (!config_1.config.statusEnabled) {
        console.log("[status] Uptime monitoring is off (STATUS_MONITOR=false).");
        return;
    }
    monitor = {
        targets: [],
        results: new Map(),
        counters: new Map(),
        updatedAt: new Date().toISOString(),
        startedAt: new Date().toISOString(),
        level: "unknown",
        ticks: 0,
        nextCheckAt: null,
        lastTargetRefreshAt: 0,
        listFailure: false,
        urlFailure: false,
        sources: "",
        simulation: undefined,
        simulationTimer: null,
    };
    const seconds = Math.round(intervalMs() / 1000);
    console.log(`[status] Uptime monitor starting. Target list from ` +
        `${config_1.config.statusTargetsUrl || "(no url)"}, falling back to ` +
        `${config_1.config.statusTargetsFile || "(no file)"}. Pinging every ${seconds}s. ` +
        `Results are served from GET /status and the live stream at WS /status/ws, not posted to Discord.`);
    client.once(discord_js_1.Events.ClientReady, () => {
        refreshTargets("startup")
            .then(() => triggerStatusTick(client, "startup"))
            .catch((err) => console.error("[status] Couldn't load the target list:", err));
    });
    scheduleNextStatusTick(client, intervalMs());
}
function checkStatusOnDemand(client) {
    if (!monitor || !config_1.config.statusEnabled || !client.isReady())
        return;
    if (Date.now() - Date.parse(monitor.updatedAt) < intervalMs() * 0.9)
        return;
    triggerStatusTick(client, "health-check");
}
