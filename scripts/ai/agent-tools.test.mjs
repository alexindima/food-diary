import test from "node:test";
import "./development-mcp-diagnostics.test.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import {
    mkdirSync,
    writeFileSync,
    unlinkSync,
    readFileSync,
    readdirSync,
    existsSync,
    mkdtempSync,
    rmSync,
    utimesSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { redactDiagnostic } from "./diagnostic-redaction.mjs";
import { summarizeEvent, compareTrials } from "./agent-trials.mjs";
import {
    candidateFileFingerprints,
    isAllowedCandidatePath,
} from "./coding-evals.mjs";
import { evaluateRuntimeProbes } from "./coding-probe-isolation.mjs";
import { sanitizeJourneyReport } from "./journey-evidence.mjs";
import {
    evidenceFile,
    nextTaskAction,
    startCheck,
    cancelCheck,
    taskDiagnostics,
} from "./task-tools.mjs";
import { repositoryRoot } from "./generate-feature.mjs";
import {
    collectMailDiagnostics,
    serverDiagnosticEvents,
} from "./runtime-diagnostics.mjs";
import { processIdentity } from "./task-runtime.mjs";
import { checkAgentRegressions, promoteRegression } from "./agent-feedback.mjs";
import { wikiFeedback } from "./wiki-feedback.mjs";

test("Wiki misses are local, deduplicated per thread and distinct from failed routes", (t) => {
    const root = mkdtempSync(join(tmpdir(), "fd-wiki-feedback-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    git("init", "--quiet");
    for (const file of ["Owner.cs", "Другой файл.cs"]) writeFileSync(join(root, file), "");
    git("add", "--", "Owner.cs", "Другой файл.cs");
    const before = git("status", "--porcelain");
    const now = new Date("2026-10-30T18:00:00Z");
    const miss = ["record", "get_development_context", "missed-consumer", "Owner.cs"];
    const record = (...args) => wikiFeedback(root, args, "private-thread", now);
    assert.throws(() => record(...miss, "../Owner.cs"), /tracked/u);
    assert.throws(() => record(...miss, "raw query"), /tracked/u);
    assert.throws(() => record("record", "get_test_plan", "raw prompt", "Owner.cs"));
    assert.equal(record(...miss, "Другой файл.cs").recorded, true);
    assert.equal(record(...miss).duplicate, true);
    assert.equal(wikiFeedback(root, miss, "other-thread", now).recorded, true);
    wikiFeedback(root, miss, "older-thread", new Date("2026-09-30T23:59:59Z"));

    const wiki = join(root, ".git/llm-wiki");
    const directory = join(wiki, "codex-misses");
    const files = readdirSync(directory);
    assert.equal(files.length, 3);
    for (const file of files) {
        const data = readFileSync(join(directory, file), "utf8");
        assert.doesNotMatch(data, /Owner|Другой|thread|raw query/u);
    }
    writeFileSync(join(directory, "f".repeat(64) + ".json"), "{");
    const failed = { recordedAtUtc: now, route: "sqlite-unavailable" };
    writeFileSync(
        join(wiki, "context-routing-telemetry.json"),
        JSON.stringify({
            events: [
                { ...failed, fallbackReason: "snapshot-mismatch", refreshAttempted: true, durationMilliseconds: 12345.75 },
                { ...failed, fallbackReason: "raw diagnostic" },
                { recordedAtUtc: now, route: "sqlite-primary", refreshAttempted: false, durationMilliseconds: 93.8 },
                { recordedAtUtc: now, route: "sqlite-primary", refreshAttempted: true, durationMilliseconds: 10000 },
                { ...failed, recordedAtUtc: "2026-09-30T00:00:00Z", refreshAttempted: true, durationMilliseconds: 99000 },
            ],
        }),
    );
    const report = record("report");
    assert.equal(report.confirmed, 2);
    assert.equal(report.unreadable, 1);
    assert.equal(report.routing.samples, 4);
    assert.deepEqual(report.routing.withRefresh, {
        samples: 2, medianMs: 10000, p95Ms: 12346, maxMs: 12346, over10s: 1,
    });
    assert.deepEqual(report.routing.withoutRefresh, {
        samples: 1, medianMs: 94, p95Ms: 94, maxMs: 94, over10s: 0,
    });
    assert.equal(report.routing.unavailable, 2);
    assert.deepEqual(report.routing.unavailableReasons, {
        "snapshot-mismatch": 1,
        other: 1,
    });
    assert.equal(report.misses.length, 1);
    assert.equal(report.misses[0].expected, "Owner.cs");
    assert.deepEqual(report.misses[0].suggestions, ["Другой файл.cs"]);
    assert.equal(report.misses[0].count, 2);
    assert.equal(record("report", "31").confirmed, 3);
    assert.equal(git("status", "--porcelain"), before);
});

test("Wiki uses need confirmed tracked evidence and do not store paths or change miss counts", (t) => {
    const root = mkdtempSync(join(tmpdir(), "fd-wiki-uses-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    git("init", "--quiet");
    writeFileSync(join(root, "Тест.spec.ts"), "");
    git("add", "--", "Тест.spec.ts");
    const before = git("status", "--porcelain");
    const now = new Date("2026-12-26T00:01:00Z");
    const id = randomUUID();
    const use = ["used", "wiki-cli", "test", "Тест.spec.ts"];
    const record = (...args) => wikiFeedback(root, args, id, now);
    assert.throws(() => record(...use, "private query"));
    assert.throws(() => record("used", "wiki-cli", "private query", use[3]));
    assert.throws(() => record("used", "private query", "test", use[3]));
    assert.throws(() => record("used", "wiki-cli", "source", "../Тест.spec.ts"), /tracked/u);
    assert.equal(record(...use).recorded, true);
    assert.equal(record(...use.slice(0, 3), "./Тест.spec.ts").duplicate, true);
    wikiFeedback(root, use, randomUUID(), now);
    wikiFeedback(root, use, id, new Date("2026-12-25T23:59:59Z"));
    const directory = join(root, ".git", "llm-wiki", "codex-uses");
    const files = readdirSync(directory);
    assert.equal(files.length, 3);
    for (const file of files) {
        const data = readFileSync(join(directory, file), "utf8");
        assert.doesNotMatch(data, /Тест|private query/u);
        assert.equal(data.includes(id), false);
        assert.equal(data.includes(createHash("sha256").update(use[3]).digest("hex")), false);
    }
    writeFileSync(join(directory, "f".repeat(64) + ".json"), JSON.stringify({
        day: "2026-12-26", tool: "wiki-cli", outcome: "private query",
    }));
    const report = record("report", "1");
    assert.equal(report.confirmed, 0);
    assert.deepEqual(report.misses, []);
    assert.equal(report.usefulness.confirmedUses, 2);
    assert.equal(report.usefulness.unlinkedUses, 2);
    assert.deepEqual(report.usefulness.byTool, { "wiki-cli": 2 });
    assert.deepEqual(report.usefulness.byOutcome, { test: 2 });
    assert.equal(report.usefulness.unreadable, 1);
    assert.equal(record("report", "2").usefulness.confirmedUses, 3);
    assert.doesNotMatch(JSON.stringify(report), /Тест|private query/u);
    assert.equal(git("status", "--porcelain"), before);
});

test("Wiki session report combines concurrent writers and only links positively identified misses", (t) => {
    const root = mkdtempSync(join(tmpdir(), "fd-wiki-sessions-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    git("init", "--quiet");
    writeFileSync(join(root, "Owner.cs"), "");
    git("add", "--", "Owner.cs");
    const now = new Date("2026-12-17T04:00:00Z");
    const id = "00000000-0000-0000-0000-000000000001";
    // Also asserted in WikiSessionUsageTests. The raw ID never enters either store.
    const session = "679f9445617093f066e25ac0";
    const miss = ["record", "get_test_plan", "missing-test", "Owner.cs"];
    wikiFeedback(root, miss, id, now);
    wikiFeedback(root, miss, "old-session", now);
    const directory = join(root, ".git", "llm-wiki", "codex-usage");
    mkdirSync(directory);
    const key = { tool: "get_test_plan", source: "request", session };
    const row = {
        key, calls: 1, errors: 0, cancelled: 0, timeouts: 0, totalMs: 300, maxMs: 300, over10s: 0,
        cacheHits: 1, cacheMisses: 0, partial: 0, unavailable: 0, lowConfidence: 0,
        ambiguous: 0, noMatch: 0, truncated: 0,
    };
    const write = (data, day = "2026-12-17") =>
        writeFileSync(
            join(directory, day + "-" + randomUUID().replaceAll("-", "") + ".json"),
            JSON.stringify({ schemaVersion: 1, dropped: 0, rows: [data] }),
        );
    write(row);
    write({
        ...row, errors: 1, timeouts: 1, over10s: 1, totalMs: 33000, maxMs: 33000,
        cacheHits: 0, cacheMisses: 1, key: { ...key, source: "environment" },
    });
    write({ ...row, key: { ...key, source: "process", session: "b".repeat(24) } });
    write({ ...row, key: { ...key, tool: "private query" } });
    write(row, "2026-12-16");
    write(row, "2026-12-18");
    const { usage, usefulness } = wikiFeedback(root, ["report", "1"], id, now);
    assert.equal(usefulness.confirmedUses, 0);
    assert.deepEqual(usefulness.mcpSessions, { total: 1, withUses: 0, withMisses: 1, both: 0, unlabelled: 0 });
    assert.equal(usage.calls, 3);
    assert.equal(usage.currentSession, session);
    assert.equal(usage.succeeded, 2);
    assert.equal(usage.unclassifiedErrors, 1);
    assert.equal(usage.unreadableLogs, 1);
    assert.equal(usage.unlinkedConfirmed, 1);
    assert.equal(usage.sessions.length, 2);
    const [thread, processOnly] = usage.sessions;
    assert.equal(thread.session, session);
    assert.equal(thread.confirmed, 1);
    assert.equal(thread.tools.get_test_plan.calls, 2);
    assert.equal(thread.tools.get_test_plan.averageMs, 16650);
    assert.equal(thread.tools.get_test_plan.maxMs, 33000);
    assert.equal(thread.tools.get_test_plan.timeouts, 1);
    assert.equal(thread.cacheHits, 1);
    assert.equal(thread.cacheMisses, 1);
    assert.equal(processOnly.confirmed, 0);
    assert.deepEqual(processOnly.sources, ["process"]);
    assert.equal(wikiFeedback(root, ["report", "2"], id, now).usage.calls, 4);
    assert.doesNotMatch(JSON.stringify(usage), /private query|Owner\.cs|00000000-0000/u);
    const limited = { ...row, truncated: 1, key: { ...key, tool: "get_development_context" } };
    write(limited);
    write({ ...limited, flowTruncated: 1, contractsTruncated: 1, compactContractsFiltered: 1 });
    write({ ...limited, flowTruncated: 1, contractsTruncated: 0, compactContractsFiltered: 1 });
    const updated = wikiFeedback(root, ["report", "1"], id, now).usage;
    assert.equal(updated.unreadableLogs, 2);
    assert.equal(updated.truncated, 2);
    assert.equal(updated.unclassifiedTruncated, 1);
    assert.equal(updated.flowTruncated, 1);
    assert.equal(updated.contractsTruncated, 1);
    assert.equal(updated.compactContractsFiltered, 1);
    assert.equal(updated.sessions[0].tools.get_development_context.truncated, 2);
    wikiFeedback(root, ["used", "get_development_context", "consumer", "Owner.cs"], id, now);
    wikiFeedback(root, ["used", "get_test_plan", "source", "Owner.cs"], id, now);
    write({ ...row, key: { ...key, session: "c".repeat(24) } });
    const labelled = wikiFeedback(root, ["report", "1"], id, now);
    assert.equal(labelled.confirmed, 2);
    assert.equal(labelled.usefulness.confirmedUses, 2);
    assert.deepEqual(labelled.usefulness.byOutcome, { consumer: 1, source: 1 });
    assert.equal(labelled.usefulness.unlinkedUses, 0);
    assert.deepEqual(labelled.usefulness.mcpSessions, { total: 2, withUses: 1, withMisses: 1, both: 1, unlabelled: 1 });
    assert.equal(labelled.usage.sessions.find((s) => s.session === session).confirmedUses, 2);
    assert.doesNotMatch(JSON.stringify(labelled.usefulness), /Owner\.cs|00000000-0000/u);
    rmSync(directory, { recursive: true });
    writeFileSync(directory, "blocked");
    const unavailable = wikiFeedback(root, ["report"], id, now);
    assert.equal(unavailable.usage.unreadableLogs, 1);
    assert.equal(unavailable.confirmed, 2);
});

test("Wiki report separates failure codes from partial components across tools and legacy snapshots", (t) => {
    const root = mkdtempSync(join(tmpdir(), "fd-wiki-errors-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    execFileSync("git", ["init", "--quiet"], { cwd: root });
    const directory = join(root, ".git", "llm-wiki", "codex-usage");
    mkdirSync(directory, { recursive: true });
    const key = { tool: "get_development_context", source: "request", session: "a".repeat(24) };
    const row = {
        key, calls: 1, errors: 1, cancelled: 0, timeouts: 0, totalMs: 300, maxMs: 300, over10s: 0,
        cacheHits: 0, cacheMisses: 0, partial: 0, unavailable: 0, lowConfidence: 0,
        ambiguous: 0, noMatch: 0, truncated: 0,
    };
    const write = (...rows) => writeFileSync(
        join(directory, "2026-12-17-" + randomUUID().replaceAll("-", "") + ".json"),
        JSON.stringify({ schemaVersion: 1, dropped: 0, rows }),
    );
    write(row, { ...row, errorCodes: { snapshot_changed: 1 } });
    write({ ...row, errorCodes: { invalid_context_input: 1 } });
    write({ ...row, calls: 2, errors: 2, errorCodes: { snapshot_changed: 1, other: 1 } });
    write({ ...row, errors: 0, partial: 1, componentFailures: { "graph-refresh": 1, "test-plan": 1 } });
    write({ ...row, key: { ...key, tool: "get_test_plan" }, timeouts: 1, errorCodes: { timeout: 1 } });
    write(row, { ...row, errorCodes: { "private query": 1 } });
    write({ ...row, errorCodes: { snapshot_changed: 1, timeout: 1 }, timeouts: 1 });
    write({ ...row, errorCodes: { cancelled: 1 } });
    write({ ...row, componentFailures: { brief: 1 } });
    write({ ...row, errors: 0, partial: 1, componentFailures: { ["__proto__"]: 1 } });
    const { usage } = wikiFeedback(root, ["report", "1"], undefined, new Date("2026-12-17T05:00:00Z"));
    assert.equal(usage.unreadableLogs, 5);
    assert.equal(usage.calls, 7);
    assert.equal(usage.succeeded, 1);
    assert.equal(usage.errors, 6);
    assert.equal(usage.unclassifiedErrors, 1);
    assert.deepEqual(usage.errorCodes, { snapshot_changed: 2, invalid_context_input: 1, other: 1, timeout: 1 });
    assert.deepEqual(usage.tools.get_test_plan.errorCodes, { timeout: 1 });
    assert.deepEqual(usage.sessions[0].tools.get_development_context.errorCodes, { snapshot_changed: 2, invalid_context_input: 1, other: 1 });
    assert.deepEqual(usage.sessions[0].componentFailures, { "graph-refresh": 1, "test-plan": 1 });
    assert.doesNotMatch(JSON.stringify(usage), /private query|__proto__/u);
});

test("Wiki report merges per-call stage totals and accepts only classified diagnostics", (t) => {
    const root = mkdtempSync(join(tmpdir(), "fd-wiki-stages-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    execFileSync("git", ["init", "--quiet"], { cwd: root });
    const directory = join(root, ".git", "llm-wiki", "codex-usage");
    mkdirSync(directory, { recursive: true });
    const row = {
        key: { tool: "get_development_context", source: "request", session: "b".repeat(24) },
        calls: 2, errors: 1, cancelled: 0, timeouts: 0, totalMs: 300, maxMs: 290, over10s: 0,
        cacheHits: 0, cacheMisses: 0, partial: 1, unavailable: 0, lowConfidence: 0, ambiguous: 0, noMatch: 0,
        truncated: 1, contractsTruncated: 1, flowTruncated: 0, compactContractsFiltered: 0,
        contractLimits: { tests: 1, links: 1 }, componentFailures: { "graph-refresh": 1 },
        graphRefreshErrors: { timeout: 1 }, errorCodes: { unexpected_error: 1 }, unexpectedErrors: { json: 1 },
    };
    const write = (fields) => writeFileSync(
        join(directory, "2026-12-17-" + randomUUID().replaceAll("-", "") + ".json"),
        JSON.stringify({ schemaVersion: 1, dropped: 0, rows: [{ ...row, ...fields }] }),
    );
    const sample = { calls: 1, totalMs: 40, maxMs: 40 };
    write({ stages: { lockWait: sample, "graph-process": { ...sample, private: "private" } } });
    write({ stages: { lockWait: { calls: 2, totalMs: 50, maxMs: 45 }, "snapshot-retry": sample } });
    write({ stages: { ["__proto__"]: sample } });
    write({ stages: { private: sample } });
    write({ stages: { lockWait: { ...sample, totalMs: -1 } } });
    write({ stages: { lockWait: { ...sample, calls: 3 } } });
    write({ unexpectedErrors: { private: 1 } });
    write({ unexpectedErrors: { json: 1, sqlite: 1 } });
    write({ graphRefreshErrors: { private: 1 } });
    write({ contractLimits: { tests: 2 } });
    const { usage } = wikiFeedback(root, ["report", "1"], undefined, new Date("2026-12-17T05:00:00Z"));
    assert.equal(usage.unreadableLogs, 8);
    assert.equal(usage.calls, 4);
    assert.deepEqual(usage.stages.lockWait, { calls: 3, totalMs: 90, maxMs: 45, averageMs: 30 });
    assert.deepEqual(usage.stages["snapshot-retry"], { ...sample, averageMs: 40 });
    assert.deepEqual(usage.sessions[0].tools.get_development_context.stages.lockWait, usage.stages.lockWait);
    assert.deepEqual(usage.graphRefreshErrors, { timeout: 2 });
    assert.deepEqual(usage.unexpectedErrors, { json: 2 });
    assert.deepEqual(usage.contractLimits, { tests: 2, links: 2 });
    assert.doesNotMatch(JSON.stringify(usage), /private|__proto__/u);
});

test("an unavailable grader environment prevents candidate execution", () => {
    let executed = false;
    const result = evaluateRuntimeProbes("owned", "candidate", {
        checkEnvironment: () => {
            throw new Error("Docker unavailable");
        },
        probe: () => {
            executed = true;
        },
    });
    assert.equal(executed, false);
    assert.equal(result.environmentError, "Docker unavailable");
    assert.equal(result.runtimeError, null);
});

test("candidate assertions and timeouts stay candidate failures while the grader works", () => {
    for (const message of ["Expected 333.33, got 333.34", "Probe timed out"]) {
        const result = evaluateRuntimeProbes("owned", "candidate", {
            checkEnvironment: () => {},
            probe: () => {
                throw new Error(message);
            },
        });
        assert.equal(result.environmentError, null);
        assert.equal(result.runtimeError, message);
    }
});

test("a grader outage during execution is reported independently from candidate output", () => {
    let checks = 0;
    const result = evaluateRuntimeProbes("owned", "candidate", {
        checkEnvironment: () => {
            if (++checks === 2) throw new Error("Docker stopped");
        },
        probe: () => {
            throw new Error("No valid probe result");
        },
    });
    assert.equal(result.runtimeError, "No valid probe result");
    assert.equal(result.environmentError, "Docker stopped");
    assert.deepEqual(
        evaluateRuntimeProbes("owned", "candidate", {
            checkEnvironment: () => {},
            probe: () => {},
        }),
        { runtimeError: null, environmentError: null },
    );
});

test("quiet live checks remain running and expose actual command and wrapper exits separately", () => {
    const id = randomUUID();
    const directory = join(repositoryRoot, ".artifacts/agent-checks", id);
    const logRelative = `.artifacts/llm-wiki/tasks/diagnostics-${id}/logs/check.log`;
    const canonicalLog = join(repositoryRoot, logRelative);
    mkdirSync(directory, { recursive: true });
    mkdirSync(
        join(
            repositoryRoot,
            `.artifacts/llm-wiki/tasks/diagnostics-${id}/logs`,
        ),
        { recursive: true },
    );
    writeFileSync(canonicalLog, "Still executing a canonical test\n");
    const quietTime = new Date(Date.now() - 90000);
    utimesSync(canonicalLog, quietTime, quietTime);
    const record = {
        id,
        checkout: repositoryRoot,
        status: "running",
        startedAtUtc: new Date(Date.now() - 120000).toISOString(),
        worker: { pid: process.pid, identity: processIdentity(process.pid) },
        executionLogPath: logRelative,
    };
    writeFileSync(join(directory, "job.json"), JSON.stringify(record));
    const live = taskDiagnostics(undefined, id).job;
    assert.equal(live.status, "running");
    assert.equal(live.workerAlive, true);
    assert.equal(live.progress.stage, "executing-check");
    assert.ok(live.progress.secondsSinceLastOutput >= 90);
    assert.equal(live.progress.silenceMeansHung, false);
    writeFileSync(
        `${canonicalLog}.execution.json`,
        JSON.stringify({ exitCode: 1 }),
    );
    writeFileSync(
        join(directory, "job.json"),
        JSON.stringify({
            ...record,
            status: "failed",
            exitCode: 0,
            finishedAtUtc: new Date().toISOString(),
        }),
    );
    const failed = taskDiagnostics(undefined, id).job;
    assert.equal(failed.status, "failed");
    assert.equal(failed.progress.stage, "finished");
    assert.equal(failed.progress.wrapperExitCode, 0);
    assert.equal(failed.progress.commandExitCode, 1);
});

test("dead worker recovery releases only its own lock and retains unverified status", () => {
    const id = randomUUID();
    const evidencePath = `.artifacts/llm-wiki/dead-worker-${id}.json`;
    const directory = join(repositoryRoot, ".artifacts/agent-checks", id);
    mkdirSync(directory, { recursive: true });
    writeFileSync(
        join(directory, "job.json"),
        JSON.stringify({
            id,
            checkout: repositoryRoot,
            evidencePath,
            status: "running",
            worker: { pid: 99999999, identity: "old" },
        }),
    );
    const lock = join(
        repositoryRoot,
        ".artifacts/agent-checks",
        `${createHash("sha256").update(evidencePath).digest("hex")}.lock`,
    );
    writeFileSync(lock, id);
    assert.equal(cancelCheck(id).status, "interrupted");
    assert.equal(existsSync(lock), false);
});

test("a file-scoped coding task rejects similarly named siblings and preserves directory scopes", () => {
    assert.equal(
        isAllowedCandidatePath("src/owned.ts", ["src/owned.ts"]),
        true,
    );
    assert.equal(
        isAllowedCandidatePath("src/owned.ts.backup", ["src/owned.ts"]),
        false,
    );
    assert.equal(
        isAllowedCandidatePath("src/feature/file.ts", ["src/feature/"]),
        true,
    );
    assert.equal(
        isAllowedCandidatePath("src/feature-neighbor/file.ts", [
            "src/feature/",
        ]),
        false,
    );
});

test("candidate scope ignores generated Vitest caches while retaining arbitrary added source files", () => {
    const root = mkdtempSync(join(tmpdir(), "fd-coding-cache-scope-"));
    const files = [
        "FoodDiary.Web.Client/src/owned.ts",
        "FoodDiary.Web.Client/node_modules/.vite/vitest/results.json",
        "FoodDiary.Web.Client/node_modules/.vitest-cache/result.js",
        "FoodDiary.Web.Client/node_modules/.vitest-cache-sibling/source.ts",
        "FoodDiary.Web.Client/node_modules/foreign/source.ts",
        "FoodDiary.Web.Client/src/node_modules/.vite/production.ts",
    ];
    try {
        for (const path of files) {
            mkdirSync(dirname(join(root, path)), { recursive: true });
            writeFileSync(join(root, path), path);
        }
        assert.deepEqual(
            Object.keys(candidateFileFingerprints(root)).sort(),
            [files[0], files[3], files[4], files[5]].sort(),
            "Generated test caches must not become production scope violations",
        );
        assert.equal(existsSync(join(root, files[1])), true);
        assert.equal(existsSync(join(root, files[2])), true);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test("live journey reports retain test counts and remove credential values from nested errors", () => {
    const report = sanitizeJourneyReport({
        stats: { expected: 3 },
        errors: [
            {
                message:
                    "Authorization: Bearer abc.def.ghi password=secret123 user@example.org",
            },
        ],
    });
    assert.equal(report.stats.expected, 3);
    for (const value of ["abc.def.ghi", "secret123", "user@example.org"])
        assert.equal(JSON.stringify(report).includes(value), false);
});

test("review promotion refuses an empty evidence proposal", () => {
    const path = join(
        repositoryRoot,
        `.artifacts/agent-feedback/empty-${randomUUID()}.proposal.json`,
    );
    mkdirSync(join(repositoryRoot, ".artifacts/agent-feedback"), {
        recursive: true,
    });
    writeFileSync(
        path,
        JSON.stringify({
            status: "awaiting-review",
            rule: "production-change-required",
            evidence: [],
        }),
    );
    try {
        assert.throws(
            () => promoteRegression(path, "reviewer", "reason"),
            /source trial evidence/u,
        );
    } finally {
        unlinkSync(path);
    }
});

test("runtime logs distinguish failed HTTP status from bundle-size output", () => {
    const events = serverDiagnosticEvents(
        "chunk-example | 539 bytes\nHTTP/1.1 GET /api/missing 404\nHTTP GET unmatched responded 404 in 0.45 ms\nError: read ECONNRESET",
    );
    assert.equal(events.length, 3);
    assert.ok(events[0].includes("404"));
});

test("mail diagnostics require matching task identity and do not infer delivery from provider readiness", async () => {
    const root = mkdtempSync(join(tmpdir(), "fd-mail-diagnostics-"));
    const id = randomUUID();
    let health = {
        task: id,
        status: "ready",
        providers: "disabled",
        private: "secret-sentinel",
    };
    let requests = 0;
    const server = createServer((request, response) => {
        requests++;
        assert.equal(request.method, "GET");
        assert.equal(request.url, "/health");
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify(health));
    });
    await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
    try {
        const directory = join(root, ".artifacts/task-runtime/mail");
        mkdirSync(directory, { recursive: true });
        const state = {
            id,
            checkout: root,
            ports: { providers: server.address().port },
            processes: [
                {
                    role: "providers",
                    pid: process.pid,
                    identity: processIdentity(process.pid),
                },
            ],
            integrations: {
                backgroundJobs: "not started",
                email: "secret-sentinel",
            },
        };
        const save = () =>
            writeFileSync(
                join(directory, "runtime.json"),
                JSON.stringify(state),
            );
        save();
        const result = await collectMailDiagnostics("mail", root);
        assert.deepEqual(result.provider, {
            processAlive: true,
            health: "ready",
            mode: "disabled-stub",
        });
        assert.equal(result.backgroundJobs, "not-started-at-launch");
        assert.equal(result.applicationOutbox, "not-observed");
        assert.equal(result.smtpDelivery, "unavailable-disabled-provider");
        assert.equal(result.endToEndDelivery, "not-verified");
        assert.equal(JSON.stringify(result).includes("secret-sentinel"), false);
        health = { ...health, task: randomUUID() };
        assert.equal(
            (await collectMailDiagnostics("mail", root)).provider.health,
            "identity-mismatch",
        );
        health = { ...health, task: id, providers: "enabled" };
        assert.equal(
            (await collectMailDiagnostics("mail", root)).smtpDelivery,
            "not-observed",
        );
        state.processes[0].identity = "reused-pid";
        save();
        assert.equal(
            (await collectMailDiagnostics("mail", root)).provider.processAlive,
            false,
        );
        assert.equal(requests, 3);
        state.processes[0].identity = null;
        save();
        assert.equal(
            (await collectMailDiagnostics("mail", root)).provider.processAlive,
            false,
        );
        state.id = undefined;
        save();
        await assert.rejects(
            collectMailDiagnostics("mail", root),
            /runtime identity/u,
        );
        assert.equal(requests, 3);
        state.checkout = root + "-foreign";
        save();
        await assert.rejects(
            collectMailDiagnostics("mail", root),
            /another checkout/u,
        );
    } finally {
        await new Promise((closed) => server.close(closed));
        assert.ok(resolve(root).startsWith(resolve(tmpdir()) + sep));
        assert.ok(root.includes("fd-mail-diagnostics-"));
        rmSync(root, { recursive: true, force: true });
    }
});

test("reviewed outcome regressions reject unchanged coding candidates", () => {
    const registry = { rules: [{ id: "production-change-required" }] };
    assert.equal(
        checkAgentRegressions({ grade: { changedPaths: [] } }, registry)[0]
            .passed,
        false,
    );
    assert.equal(
        checkAgentRegressions(
            { grade: { changedPaths: ["owning-capability.ts"] } },
            registry,
        )[0].passed,
        true,
    );
});

test("diagnostics retain the error and location while removing credential and query values", () => {
    const value = redactDiagnostic(
        "error src/a.ts:12 password=secret123 Authorization: Bearer abc.def.ghi user@example.org http://u:p@127.0.0.1/api?code=private&date=2026-01-01",
    );
    assert.match(value, /src\/a.ts:12/u);
    for (const secret of [
        "secret123",
        "abc.def.ghi",
        "user@example.org",
        "u:p@",
        "code=private",
        "date=2026",
    ])
        assert.equal(value.includes(secret), false);
});

test("trace events include tool failures without full output or reasoning", () => {
    const value = summarizeEvent(
        {
            type: "item.completed",
            item: {
                type: "command_execution",
                command: "node check",
                exit_code: 1,
                aggregated_output:
                    "large irrelevant output\nerror path.ts:3 password=private",
            },
        },
        4,
    );
    assert.equal(value.exitCode, 1);
    assert.equal(value.sequence, 4);
    assert.equal(JSON.stringify(value).includes("irrelevant"), false);
    assert.equal(JSON.stringify(value).includes("private"), false);
    assert.equal(
        summarizeEvent(
            {
                type: "item.completed",
                item: { type: "reasoning", text: "internal" },
            },
            5,
        ).text,
        undefined,
    );
});

test("instruction comparison refuses unmatched dependencies and small-sample gain claims", () => {
    const row = {
        id: "usda",
        baseline: "abc",
        cliVersion: "same",
        instructionsHash: "same",
        harnessHash: "same",
        graderEngineHash: "same",
        graderHash: "same",
        corpusHash: "same",
        dependencyLockHash: "one",
        timeoutMinutes: 20,
        status: "completed",
        passed: true,
        durationMs: 12,
    };
    const result = compareTrials([
        { ...row, variant: "control" },
        { ...row, variant: "api-skill" },
        { ...row, dependencyLockHash: "two", variant: "api-skill" },
    ]);
    assert.equal(result.comparisons.length, 2);
    assert.equal(result.comparisons[0].control.samples, 1);
    assert.equal(result.comparisons[0].skill.samples, 1);
    assert.equal(result.comparisons[0].verdict, "insufficient-data");
});

test("task tools reject external evidence and choose a failed check before claiming completion", () => {
    const name = `agent-tool-fixture-${randomUUID()}`;
    const relativePath = `.artifacts/llm-wiki/${name}.json`;
    const path = join(repositoryRoot, relativePath);
    mkdirSync(join(repositoryRoot, ".artifacts/llm-wiki"), { recursive: true });
    writeFileSync(
        path,
        JSON.stringify({
            git: { base: "a".repeat(40) },
            change: { changedPaths: [] },
            checks: [
                {
                    id: "architecture-tests",
                    status: "failed",
                    reason: "Boundary failed",
                },
            ],
        }),
    );
    try {
        assert.throws(() => evidenceFile("../../secrets.json"));
        assert.throws(() =>
            evidenceFile(".artifacts/llm-wiki/../secrets.json"),
        );
        assert.equal(nextTaskAction(relativePath).state, "repair-required");
        assert.throws(() =>
            startCheck(relativePath, "arbitrary-shell-command"),
        );
        assert.throws(() =>
            startCheck(relativePath, "architecture-tests", 999),
        );
    } finally {
        unlinkSync(path);
    }
});

test("skill examples are grounded in current decoder and actual authorization tests", () => {
    const text = readFileSync(
        join(
            repositoryRoot,
            ".agents/skills/fooddiary-api-change/references/examples.md",
        ),
        "utf8",
    );
    const paths = [...text.matchAll(/(?:Source|Check): `([^`]+)`/gu)].map(
        (match) => match[1],
    );
    assert.equal(paths.length, 4);
    for (const path of paths)
        assert.ok(readFileSync(join(repositoryRoot, path), "utf8").length > 0);
    const example = /```typescript\n([\s\S]*?)\n```/u.exec(text)[1];
    assert.ok(
        readFileSync(join(repositoryRoot, paths[0]), "utf8")
            .replaceAll("\r\n", "\n")
            .includes(example.trim()),
    );
});
