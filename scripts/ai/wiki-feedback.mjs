import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const tools = [
    "get_development_context",
    "get_change_context",
    "trace_backend_flow",
    "get_test_plan",
    "wiki-cli",
];
const reasons = [
    "missing",
    "wrong-owner",
    "missed-consumer",
    "missing-test",
    "stale",
    "truncated",
    "unavailable",
];
const outcomes = ["source", "consumer", "test"];
// Mirror ContextRoutingTelemetryStore.NormalizeFallbackReason. Never echo raw diagnostics.
const routeReasons = new Set([
    "graph-refresh-failed",
    "sqlite-error",
    "database-missing",
    "fts-projection-not-ready",
    "snapshot-mismatch",
    "sqlite-no-candidates",
    "sqlite-reader-not-configured",
]);
const usage = [
    "node scripts/ai/wiki-feedback.mjs record <tool> <reason> <expected-file> [suggested-file]",
    "node scripts/ai/wiki-feedback.mjs used <tool> <outcome> <used-file>",
    "node scripts/ai/wiki-feedback.mjs report [days]",
    tools.join(" | "),
    reasons.join(" | "),
    outcomes.join(" | "),
].join("\n");

const hash = (value) => createHash("sha256").update(value).digest("hex");
// Mirror WikiSessionUsage.SessionTag. Old misses without a tag remain valid.
const sessionTag = (thread) =>
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(thread ?? "") &&
    thread !== "00000000-0000-0000-0000-000000000000"
        ? hash("fooddiary-wiki:" + thread.toLowerCase()).slice(0, 24)
        : undefined;
const entries = (path) =>
    existsSync(path) ? readdirSync(path, { withFileTypes: true }) : [];

const counters = [
    "calls", "errors", "cancelled", "timeouts", "totalMs", "maxMs", "over10s",
    "cacheHits", "cacheMisses", "partial", "unavailable", "lowConfidence",
    "ambiguous", "noMatch", "truncated",
];
const truncationCounters = ["flowTruncated", "contractsTruncated", "compactContractsFiltered"];
const reportCounters = [...counters, ...truncationCounters];
// Mirror WikiSessionUsage. Reject non-category keys before merging any writer's counters.
const errorCodes = new Set([
    "repository_not_found", "wiki_unavailable", "wiki_command_failed", "index_stale",
    "context_search_unavailable", "test_plan_scope_required", "invalid_repository_path",
    "snapshot_changed", "invalid_revision_range", "timeout", "cancelled", "unexpected_error",
    "task_unavailable", "invalid_context_input", "other",
]);
const components = new Set([
    "context-search", "graph-refresh", "flow-scope", "module-contracts", "brief", "test-plan", "other",
]);
const unexpectedErrors = new Set([
    "sqlite", "json", "io", "access", "argument", "invalid-operation", "timeout", "cancellation", "other",
]);
const contractLimits = new Set([
    "seeds", "bridges", "links", "consumers", "implementations", "owner-references", "tests", "handler-tests",
    "transaction-calls", "generated-clients", "compact",
]);
const stages = new Set([
    "snapshot-retry",
    "plan-snapshot", "plan-cache-wait", "plan-queue", "plan-process", "graph-queue", "graph-process",
    "graph-wait", "sqlite-search", "lockWait", "databaseOpen", "sourceSnapshot", "inventoryAndIndexInputs",
    "catalogPrefetch", "sourceInventory", "preWriteSnapshot", "typescriptExtraction", "queryProjections",
    "compiledIndexes", "contextDocumentation", "csharpExtraction", "sourceRows", "contextSearch", "buildSummary",
    "finalSourceSnapshot", "ownershipValidation", "publicationMetadata", "transactionCommit", "fingerprintPublication", "databaseClose",
]);
const validCount = (value) => Number.isSafeInteger(value) && value >= 0;
function validBreakdown(values, allowed, limit) {
    return values !== null && typeof values === "object" && !Array.isArray(values) &&
        Object.entries(values).every(([key, count]) => allowed.has(key) && validCount(count) && count > 0 && count <= limit);
}
function validDetails(row) {
    const subset = (values, allowed, limit = 0) => values === undefined ||
        (validBreakdown(values, allowed, limit) &&
            Object.values(values).reduce((total, count) => total + count, 0) <= limit);
    return subset(row.unexpectedErrors, unexpectedErrors, row.errorCodes?.unexpected_error) &&
        subset(row.graphRefreshErrors, errorCodes, row.componentFailures?.["graph-refresh"]) &&
        (row.contractLimits === undefined || validBreakdown(row.contractLimits, contractLimits, row.contractsTruncated ?? 0)) &&
        (row.stages === undefined || (row.stages !== null && typeof row.stages === "object" && !Array.isArray(row.stages) &&
            Object.entries(row.stages).every(([key, value]) => stages.has(key) && validCount(value?.calls) &&
                value.calls > 0 && value.calls <= row.calls && validCount(value.totalMs) && validCount(value.maxMs) &&
                value.maxMs <= value.totalMs && value.totalMs <= value.maxMs * value.calls)));
}
function validFailures(row) {
    // A failed call has a single code. Several components can fail on a partial call.
    return (row.errorCodes === undefined ||
        (validBreakdown(row.errorCodes, errorCodes, row.errors) &&
            Object.values(row.errorCodes).reduce((sum, count) => sum + count, 0) === row.errors &&
            (row.errorCodes.timeout ?? 0) === row.timeouts && (row.errorCodes.cancelled ?? 0) === row.cancelled)) &&
        (row.componentFailures === undefined || validBreakdown(row.componentFailures, components, row.partial));
}
function validTruncation(row) {
    // Older writers kept only the union of the two signals.
    if (truncationCounters.every((name) => row[name] === undefined)) return true;
    return truncationCounters.every((name) => validCount(row[name]) && row[name] <= row.truncated) &&
        row.compactContractsFiltered <= row.contractsTruncated &&
        row.truncated <= row.flowTruncated + row.contractsTruncated;
}
function validRow(row) {
    const key = row?.key;
    return key && typeof key.session === "string" && /^[a-f0-9]{24}$/u.test(key.session) &&
        ["process", "request", "environment"].includes(key.source) &&
        tools.includes(key.tool) && key.tool !== "wiki-cli" &&
        counters.every((name) => validCount(row[name])) && row.calls > 0 && row.errors <= row.calls &&
        row.partial <= row.calls && row.truncated <= row.calls && validTruncation(row) && validFailures(row) && validDetails(row);
}

function merge(totals, row) {
    for (const name of reportCounters) {
        if (!row[name]) continue;
        totals[name] = name === "maxMs"
            ? Math.max(totals[name] ?? 0, row[name])
            : (totals[name] ?? 0) + row[name];
    }
    if (row.truncated && row.flowTruncated === undefined)
        totals.unclassifiedTruncated = (totals.unclassifiedTruncated ?? 0) + row.truncated;
    if (row.errors && row.errorCodes === undefined)
        totals.unclassifiedErrors = (totals.unclassifiedErrors ?? 0) + row.errors;
    for (const field of ["errorCodes", "componentFailures", "graphRefreshErrors", "unexpectedErrors", "contractLimits"]) {
        if (!row[field]) continue;
        const counts = totals[field] ??= {};
        for (const [category, count] of Object.entries(row[field]))
            counts[category] = (counts[category] ?? 0) + count;
    }
    for (const [name, { calls, totalMs, maxMs }] of Object.entries(row.stages ?? {})) {
        const stage = (totals.stages ??= {})[name] ??= { calls: 0, totalMs: 0, maxMs: 0 };
        stage.calls += calls;
        stage.totalMs += totalMs;
        stage.maxMs = Math.max(stage.maxMs, maxMs);
        stage.averageMs = Math.round(stage.totalMs / stage.calls);
    }
    totals.errors ??= 0;
    totals.succeeded = totals.calls - totals.errors;
    totals.averageMs = Math.round((totals.totalMs ?? 0) / totals.calls);
}

// One snapshot per writer and UTC day in the common Git directory. Never
// attribute process-only activity or legacy feedback by timing proximity.
function usageSummary(common, since, day, confirmed, tagged, currentSession) {
    const directory = join(common, "llm-wiki", "codex-usage");
    const sessions = new Map();
    const summary = {
        retentionDays: 30, calls: 0, succeeded: 0, errors: 0,
        tools: {}, sessions: [], unlinkedConfirmed: confirmed, dropped: 0, unreadableLogs: 0,
    };
    const earliest = Math.max(since, Date.parse(day) - (summary.retentionDays - 1) * 86400000);
    let snapshots;
    try {
        snapshots = entries(directory);
    } catch {
        summary.unreadableLogs++;
        return summary;
    }
    for (const entry of snapshots) {
        if (!entry.isFile() || !/^\d{4}-\d\d-\d\d-[a-f0-9]{32}\.json$/u.test(entry.name))
            continue;
        const date = entry.name.slice(0, 10);
        const timestamp = Date.parse(date);
        if (date > day || !Number.isFinite(timestamp) || timestamp < earliest) continue;
        try {
            const path = join(directory, entry.name);
            // Up to 256 rows with bounded stage summaries and failure categories.
            if (statSync(path).size > 1024 * 1024) throw new Error("Oversized usage snapshot");
            const data = JSON.parse(readFileSync(path, "utf8"));
            if (data.schemaVersion !== 1 || !validCount(data.dropped) ||
                !Array.isArray(data.rows) || data.rows.length > 256 || !data.rows.every(validRow))
                throw new Error("Invalid usage snapshot");
            summary.dropped += data.dropped;
            for (const row of data.rows) {
                const { source, session, tool } = row.key;
                const id = source === "process" ? "process:" + session : session;
                let group = sessions.get(id);
                if (!group) {
                    const count = source === "process" ? 0 : (tagged.get(session) ?? 0);
                    summary.unlinkedConfirmed -= count;
                    group = { session, sources: [], lastSeen: date, confirmed: count, tools: {} };
                    sessions.set(id, group);
                }
                if (!group.sources.includes(source)) group.sources.push(source);
                if (date > group.lastSeen) group.lastSeen = date;
                merge(summary, row);
                merge(summary.tools[tool] ??= {}, row);
                merge(group, row);
                merge(group.tools[tool] ??= {}, row);
            }
        } catch {
            summary.unreadableLogs++;
        }
    }
    if (sessions.has(currentSession)) summary.currentSession = currentSession;
    summary.sessions = [...sessions.values()].sort((a, b) =>
        b.lastSeen.localeCompare(a.lastSeen) || b.calls - a.calls || a.session.localeCompare(b.session));
    return summary;
}

function validDay(day) {
    return typeof day === "string" && /^\d{4}-\d\d-\d\d$/u.test(day) &&
        Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
}

// Confirmed use and a confirmed gap can coexist. Never infer either from
// successful transport, missing feedback, or activity in an untagged process.
function summarizeUsefulness(directory, since, day, sessions) {
    const reach = { total: 0, withUses: 0, withMisses: 0, both: 0, unlabelled: 0 };
    const summary = {
        confirmedUses: 0, byTool: {}, byOutcome: {}, unlinkedUses: 0, unreadable: 0, mcpSessions: reach,
    };
    const tagged = new Map();
    let files;
    try {
        files = entries(directory);
    } catch {
        summary.unreadable++;
        files = [];
    }
    for (const entry of files) {
        if (!entry.isFile() || !/^[a-f0-9]{64}\.json$/u.test(entry.name)) continue;
        try {
            const path = join(directory, entry.name);
            if (statSync(path).size > 1024) throw new Error("Oversized use record");
            const row = JSON.parse(readFileSync(path, "utf8"));
            if (!tools.includes(row.tool) || !outcomes.includes(row.outcome) || !validDay(row.day) ||
                (row.session !== undefined && (typeof row.session !== "string" || !/^[a-f0-9]{24}$/u.test(row.session))))
                throw new Error("Invalid use record");
            if (Date.parse(row.day) < since || row.day > day) continue;
            summary.confirmedUses++;
            summary.byTool[row.tool] = (summary.byTool[row.tool] ?? 0) + 1;
            summary.byOutcome[row.outcome] = (summary.byOutcome[row.outcome] ?? 0) + 1;
            if (row.session) tagged.set(row.session, (tagged.get(row.session) ?? 0) + 1);
        } catch {
            summary.unreadable++;
        }
    }
    summary.unlinkedUses = summary.confirmedUses;
    for (const group of sessions) {
        if (group.sources.includes("process")) continue;
        group.confirmedUses = tagged.get(group.session) ?? 0;
        summary.unlinkedUses -= group.confirmedUses;
        reach.total++;
        if (group.confirmedUses) reach.withUses++;
        if (group.confirmed) reach.withMisses++;
        if (group.confirmedUses && group.confirmed) reach.both++;
        if (!group.confirmedUses && !group.confirmed) reach.unlabelled++;
    }
    return summary;
}

function routeTiming(durations) {
    durations.sort((a, b) => a - b);
    const samples = durations.length;
    if (!samples) return { samples: 0 };
    const percentile = fraction => Math.round(durations[Math.ceil(samples * fraction) - 1]);
    return {
        samples, medianMs: percentile(0.5), p95Ms: percentile(0.95),
        maxMs: percentile(1), over10s: durations.filter(ms => ms > 10000).length,
    };
}

// Keep the existing automatic route samples separate. A successful search
// can still miss the implementation, and evaluation traffic can be present.
function routeSummary(common, since, now) {
    const withRefresh = [];
    const withoutRefresh = [];
    const worktrees = join(common, "worktrees");
    const roots = [
        common,
        ...entries(worktrees)
            .filter((item) => item.isDirectory())
            .map((item) => join(worktrees, item.name)),
    ];
    const summary = {
        samples: 0,
        unavailable: 0,
        unavailableReasons: {},
        unreadableLogs: 0,
    };
    for (const root of roots) {
        const log = join(root, "llm-wiki", "context-routing-telemetry.json");
        if (!existsSync(log)) continue;
        try {
            const { events } = JSON.parse(readFileSync(log, "utf8"));
            for (const event of events) {
                const time = Date.parse(event.recordedAtUtc);
                if (!Number.isFinite(time) || time < since || time > now) continue;
                summary.samples++;
                const ms = event.durationMilliseconds;
                if (Number.isFinite(ms) && ms >= 0 && typeof event.refreshAttempted === "boolean") {
                    (event.refreshAttempted ? withRefresh : withoutRefresh).push(ms);
                }
                if (event.route !== "sqlite-unavailable") continue;
                summary.unavailable++;
                const reason = routeReasons.has(event.fallbackReason)
                    ? event.fallbackReason
                    : "other";
                const counts = summary.unavailableReasons;
                counts[reason] = (counts[reason] ?? 0) + 1;
            }
        } catch {
            summary.unreadableLogs++;
        }
    }
    summary.withRefresh = routeTiming(withRefresh);
    summary.withoutRefresh = routeTiming(withoutRefresh);
    return summary;
}

export function wikiFeedback(
    root,
    args,
    thread = process.env.CODEX_THREAD_ID,
    now = new Date(),
) {
    const [action, tool, reason, expected, suggested] = args;
    const git = (...argv) =>
        execFileSync("git", argv, {
            cwd: root,
            encoding: "utf8",
            maxBuffer: 16 * 1024 * 1024,
        });
    const common = git(
        "rev-parse",
        "--path-format=absolute",
        "--git-common-dir",
    ).trimEnd();
    const directory = join(common, "llm-wiki", "codex-misses");
    const usesDirectory = join(common, "llm-wiki", "codex-uses");
    const tracked = git("ls-files", "--cached", "--full-name", "-z")
        .split("\0")
        .filter(Boolean);
    const day = now.toISOString().slice(0, 10);
    const used = action === "used";
    if (action === "record" || used) {
        if (
            args.length < 4 ||
            args.length > (used ? 4 : 5) ||
            !tools.includes(tool) ||
            !(used ? outcomes : reasons).includes(reason)
        )
            throw new Error(usage);
        const file = (input) => {
            const path = input.replaceAll("\\", "/").replace(/^\.\//u, "");
            if (!tracked.includes(path))
                throw new Error("Use a tracked repository-relative file.");
            return hash(path);
        };
        const evidence = file(expected);
        const session = sessionTag(thread);
        // For a use the tracked path contributes only to the opaque deduplication key.
        const event = used ? { day, tool, outcome: reason, session } : {
            day,
            tool,
            reason,
            expected: evidence,
            suggested: suggested === undefined ? null : file(suggested),
            session,
        };
        // Independent exclusive files let simultaneous sessions write without
        // sharing a lock. Retrying a gap with a new suggestion counts once.
        const key = hash(
            JSON.stringify([day, thread || randomUUID(), tool, reason, evidence]),
        );
        const target = used ? usesDirectory : directory;
        mkdirSync(target, { recursive: true });
        try {
            writeFileSync(join(target, key + ".json"), JSON.stringify(event), {
                flag: "wx",
                mode: 0o600,
            });
            return { recorded: true };
        } catch (error) {
            if (error.code === "EEXIST") return { recorded: false, duplicate: true };
            throw error;
        }
    }
    const days = Number(args[1] ?? 30);
    if (
        action !== "report" ||
        args.length > 2 ||
        !Number.isInteger(days) ||
        days < 1 ||
        days > 3650
    )
        throw new Error(usage);
    const since = Date.parse(day) - (days - 1) * 86400000;
    const names = new Map(tracked.map((path) => [hash(path), path]));
    const groups = new Map();
    const tagged = new Map();
    let confirmed = 0;
    let unreadable = 0;
    for (const entry of entries(directory)) {
        if (!entry.isFile() || !/^[a-f0-9]{64}\.json$/u.test(entry.name)) continue;
        try {
            const row = JSON.parse(readFileSync(join(directory, entry.name), "utf8"));
            if (
                !tools.includes(row.tool) ||
                !reasons.includes(row.reason) ||
                !validDay(row.day) ||
                !/^[a-f0-9]{64}$/u.test(row.expected) ||
                (row.suggested !== null && !/^[a-f0-9]{64}$/u.test(row.suggested))
            ) {
                throw new Error("Invalid feedback");
            }
            if (Date.parse(row.day) < since || row.day > day) continue;
            const key = [row.tool, row.reason, row.expected].join("/");
            const group = groups.get(key) ?? {
                tool: row.tool,
                reason: row.reason,
                expected: names.get(row.expected) ?? "(no longer tracked)",
                suggestions: new Set(),
                count: 0,
                lastSeen: row.day,
            };
            if (row.suggested)
                group.suggestions.add(names.get(row.suggested) ?? "(no longer tracked)");
            if (row.day > group.lastSeen) group.lastSeen = row.day;
            group.count++;
            confirmed++;
            if (typeof row.session === "string" && /^[a-f0-9]{24}$/u.test(row.session))
                tagged.set(row.session, (tagged.get(row.session) ?? 0) + 1);
            groups.set(key, group);
        } catch {
            unreadable++;
        }
    }
    const misses = [...groups.values()].map((group) => ({
        ...group,
        suggestions: [...group.suggestions].sort(),
    }));
    misses.sort(
        (a, b) =>
            b.count - a.count ||
            b.lastSeen.localeCompare(a.lastSeen) ||
            a.expected.localeCompare(b.expected),
    );
    const activity = usageSummary(common, since, day, confirmed, tagged, sessionTag(thread));
    return {
        days,
        confirmed,
        misses,
        unreadable,
        routing: routeSummary(common, since, now),
        usage: activity,
        usefulness: summarizeUsefulness(usesDirectory, since, day, activity.sessions),
    };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        const root = fileURLToPath(new URL("../../", import.meta.url));
        console.log(JSON.stringify(wikiFeedback(root, process.argv.slice(2)), null, 2));
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
