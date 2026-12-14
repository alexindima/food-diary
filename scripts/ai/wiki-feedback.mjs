import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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
    "node scripts/ai/wiki-feedback.mjs report [days]",
    tools.join(" | "),
    reasons.join(" | "),
].join("\n");

const hash = (value) => createHash("sha256").update(value).digest("hex");
const entries = (path) =>
    existsSync(path) ? readdirSync(path, { withFileTypes: true }) : [];

// Keep the existing automatic route samples separate. A successful search
// can still miss the implementation, and evaluation traffic can be present.
function routeSummary(common, since, now) {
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
    const tracked = git("ls-files", "--cached", "--full-name", "-z")
        .split("\0")
        .filter(Boolean);
    const day = now.toISOString().slice(0, 10);
    if (action === "record") {
        if (
            args.length < 4 ||
            args.length > 5 ||
            !tools.includes(tool) ||
            !reasons.includes(reason)
        )
            throw new Error(usage);
        const file = (input) => {
            const path = input.replaceAll("\\", "/").replace(/^\.\//u, "");
            if (!tracked.includes(path))
                throw new Error("Use a tracked repository-relative file.");
            return hash(path);
        };
        const event = {
            day,
            tool,
            reason,
            expected: file(expected),
            suggested: suggested === undefined ? null : file(suggested),
        };
        // Independent exclusive files let simultaneous sessions write without
        // sharing a lock. Retrying a gap with a new suggestion counts once.
        const key = hash(
            JSON.stringify([day, thread || randomUUID(), tool, reason, event.expected]),
        );
        mkdirSync(directory, { recursive: true });
        try {
            writeFileSync(join(directory, key + ".json"), JSON.stringify(event), {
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
    let confirmed = 0;
    let unreadable = 0;
    for (const entry of entries(directory)) {
        if (!entry.isFile() || !/^[a-f0-9]{64}\.json$/u.test(entry.name)) continue;
        try {
            const row = JSON.parse(readFileSync(join(directory, entry.name), "utf8"));
            if (
                !tools.includes(row.tool) ||
                !reasons.includes(row.reason) ||
                !/^\d{4}-\d\d-\d\d$/u.test(row.day) ||
                !/^[a-f0-9]{64}$/u.test(row.expected) ||
                (row.suggested !== null && !/^[a-f0-9]{64}$/u.test(row.suggested))
            ) {
                throw new Error("Invalid feedback");
            }
            const recorded = Date.parse(row.day);
            if (
                !Number.isFinite(recorded) ||
                new Date(recorded).toISOString().slice(0, 10) !== row.day
            )
                throw new Error("Invalid feedback date");
            if (recorded < since || row.day > day) continue;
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
    return {
        days,
        confirmed,
        misses,
        unreadable,
        routing: routeSummary(common, since, now),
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
