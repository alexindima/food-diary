import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { repositoryRoot } from "./generate-feature.mjs";

export const profiles = {
    recipes: "Modules/Recipes/tests/FoodDiary.Modules.Recipes.Domain.Tests",
    exercises:
        "Modules/Exercises/tests/FoodDiary.Modules.Exercises.Domain.Tests",
    tdee: "Modules/Tdee/tests/FoodDiary.Modules.Tdee.Application.Tests",
    billing: "Modules/Billing/tests/FoodDiary.Modules.Billing.Domain.Tests",
    identity:
        "Modules/Identity/tests/FoodDiary.Modules.Identity.Presentation.Tests",
};

// Recipes has a separate job in the AI behavior workflow.
export function ciProfiles(paths) {
    const all = Object.keys(profiles).filter((name) => name !== "recipes");
    const modules = new Set();
    for (const path of paths) {
        if (path.startsWith("docs/") || path.startsWith("FoodDiary.Web.Client/"))
            continue;
        if (!path.startsWith("Modules/")) return all;
        modules.add(path.split("/")[1]);
    }
    // Tdee.Application references Exercises.Contracts. Keep their existing joint CI run.
    if (modules.has("Exercises") || modules.has("Tdee")) {
        modules.add("Exercises");
        modules.add("Tdee");
    }
    const selected = all.filter((name) =>
        modules.has(profiles[name].split("/")[1]),
    );
    return selected.length ? selected : all;
}

function readJson(path) {
    return JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/u, ""));
}

export function checkReport(report, config) {
    const floor = config.thresholds.break;
    if (!Number.isFinite(floor) || floor < 80 || floor > 100) {
        throw new Error("Expected a mutation threshold between 80 and 100");
    }
    if (report.schemaVersion !== "2" || !config.mutate?.length) {
        throw new Error(
            "Expected a Stryker v2 report and explicit mutation targets",
        );
    }

    const files = Object.entries(report.files);
    const failures = [];
    const results = [];
    for (const pattern of config.mutate) {
        const target = pattern.replace(/^\*\*\//u, "");
        const matches = files.filter(([path]) =>
            ("/" + path.replaceAll("\\", "/")).endsWith("/" + target),
        );
        if (matches.length !== 1) {
            throw new Error(
                `Expected one report entry for ${target}, found ${matches.length}`,
            );
        }

        const counts = {
            Killed: 0,
            Survived: 0,
            NoCoverage: 0,
            Ignored: 0,
            CompileError: 0,
        };
        for (const { status } of matches[0][1].mutants) {
            if (!Object.hasOwn(counts, status)) {
                throw new Error(
                    `${target} has inconclusive mutation status ${status}`,
                );
            }
            counts[status]++;
        }
        const total = counts.Killed + counts.Survived + counts.NoCoverage;
        if (!total) {
            throw new Error(`No testable mutations for ${target}`);
        }
        const score = (100 * counts.Killed) / total;
        const summary =
            `${target} ${counts.Killed}/${total} killed (${score.toFixed(2)}%), ` +
            `${counts.Survived} survived, ${counts.NoCoverage} uncovered, ` +
            `${counts.CompileError} compile errors, ${counts.Ignored} ignored`;
        results.push(summary);
        if (score < floor) failures.push(summary);
    }
    if (failures.length) {
        throw new Error(`Below ${floor}% per file\n${failures.join("\n")}`);
    }
    return results;
}

function verifyProfile(name) {
    const cwd = join(repositoryRoot, profiles[name]);
    const config = readJson(join(cwd, "stryker-config.json"))["stryker-config"];
    const root = join(repositoryRoot, ".artifacts", "ai-verification");
    const reports = join(root, "mutation");
    mkdirSync(reports, { recursive: true });
    // A previous report or a DLL being mutated by a concurrent run must never be reused.
    const output = mkdtempSync(join(reports, name + "-"));
    const build = join(root, "mutation-build", basename(output));
    const options = {
        cwd,
        windowsHide: true,
        stdio: "inherit",
        env: {
            ...process.env,
            ArtifactsPath: build,
            UseArtifactsOutput: "true",
            RestoreLockedMode: "true",
        },
    };
    function dotnet(...args) {
        const result = spawnSync("dotnet", args, options);
        if (result.error) throw result.error;
        if (result.status !== 0) {
            throw new Error(
                `dotnet ${args[0]} failed (${result.signal ?? result.status})`,
            );
        }
    }

    console.log(`Running ${name}, reports in ${output}`);
    // Buildalyzer needs the transitive reference assemblies before Stryker analyzes the project.
    dotnet("build", "--artifacts-path", build, "--configuration", "Debug");
    dotnet("stryker", "--skip-version-check", "--output", output);
    const report = readJson(join(output, "reports", "mutation-report.json"));
    for (const line of checkReport(report, config)) console.log(line);
}

export function run(args) {
    if (args.length === 1 && args[0] === "--ci-profiles") {
        const paths = readFileSync(0, "utf8").split("\0").filter(Boolean);
        console.log(JSON.stringify(ciProfiles(paths)));
        return;
    }
    if (args.length > 1 || (args.length && !Object.hasOwn(profiles, args[0]))) {
        throw new Error(
            `Expected one of ${Object.keys(profiles).join(", ")} or no argument`,
        );
    }

    for (const name of args.length ? args : Object.keys(profiles)) {
        try {
            verifyProfile(name);
        } catch (error) {
            console.error(`${name} mutation check failed: ${error.message}`);
            process.exitCode = 1;
        }
    }
}

if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(process.argv[1]).href
) {
    run(process.argv.slice(2));
}
