import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { repositoryRoot } from "./generate-feature.mjs";
import {
    checkReport,
    ciProfiles,
    profiles,
    run,
} from "./verify-backend-mutation.mjs";

const config = {
    mutate: ["**/Rules/Policy.cs"],
    thresholds: { break: 80 },
};
function file(...statuses) {
    return { mutants: statuses.map((status) => ({ status })) };
}

function report(...statuses) {
    return {
        schemaVersion: "2",
        files: { "D:\\App\\Rules\\Policy.cs": file(...statuses) },
    };
}

test("every profile produces reports and exercises its intended sources", () => {
    const targets = {
        recipes: [
            "**/Nutrition/RecipeNutritionPolicy.cs",
            "**/Nutrition/RecipeNutritionIngredient.cs",
        ],
        exercises: ["**/Entities/Tracking/ExerciseEntry.cs"],
        tdee: ["**/Services/TdeeCalculator.cs"],
        billing: ["**/BillingPremiumAccessPolicy.cs"],
        identity: ["**/Security/AdminSessionAuthorizationHandler.cs"],
    };
    const filters = {
        recipes: "FullyQualifiedName~RecipeNutrition",
        tdee: "FullyQualifiedName~TdeeCalculatorTests",
        billing: "FullyQualifiedName~PremiumAccess_",
        identity: "FullyQualifiedName~AdminSessionAuthorizationTests",
    };
    assert.deepEqual(Object.keys(profiles).sort(), Object.keys(targets).sort());
    for (const [name, dir] of Object.entries(profiles)) {
        const path = join(repositoryRoot, dir, "stryker-config.json");
        const settings = JSON.parse(readFileSync(path, "utf8"))[
            "stryker-config"
        ];
        assert.deepEqual(settings.mutate, targets[name]);
        assert.equal(settings["test-case-filter"], filters[name]);
        assert.equal(settings["break-on-initial-test-failure"], true);
        assert.equal(settings["coverage-analysis"], "off");
        assert.ok(
            settings.reporters.includes("json") &&
                settings.reporters.includes("html"),
        );
        const files = Object.fromEntries(
            targets[name].map((pattern) => [pattern.slice(3), file("Killed")]),
        );
        assert.equal(
            checkReport({ schemaVersion: "2", files }, settings).length,
            targets[name].length,
        );
    }
});

test("CI selects each affected module once and leaves recipes to AI behavior", () => {
    assert.deepEqual(ciProfiles(["Modules/Identity/Presentation/Policy.cs"]), [
        "identity",
    ]);
    assert.deepEqual(
        ciProfiles([
            "Modules/Billing/Domain.Contracts/BillingPremiumAccessPolicy.cs",
            "Modules/Billing/tests/BillingInvariantTests.cs",
            "docs/README.md",
            "FoodDiary.Web.Client/src/app/app.ts",
            "Modules/Recipes/Domain/Recipe.cs",
            "Modules/Tdee/Application/Services/TdeeCalculator.cs",
        ]),
        ["exercises", "tdee", "billing"],
    );
});

test("shared changes, manual runs and unrecognized diffs select the full backend matrix", () => {
    const all = ["exercises", "tdee", "billing", "identity"];
    assert.deepEqual(ciProfiles([]), all);
    assert.deepEqual(ciProfiles(["Modules/Other/File.cs"]), all);
    assert.deepEqual(
        ciProfiles(["Modules/Billing/Rule.cs", "Directory.Build.props"]),
        all,
    );
});

test("a score exactly at the floor passes, ignoring skipped and uncompilable mutations", () => {
    const data = report(
        "Killed",
        "Killed",
        "Killed",
        "Killed",
        "Survived",
        "Ignored",
        "CompileError",
    );
    assert.match(checkReport(data, config)[0], /4\/5 killed/);
    data.files["D:\\App\\Rules\\Policy.cs"].mutants.push({
        status: "NoCoverage",
    });
    assert.throws(() => checkReport(data, config), /Below 80%/);
});

test("a strong file cannot hide a missing target or a weak result in a smaller file", () => {
    const settings = {
        ...config,
        mutate: [...config.mutate, "**/Rules/Conversion.cs"],
    };
    const data = report("Killed", "Killed", "Killed", "Killed", "Killed");
    assert.throws(() => checkReport(data, settings), /Conversion.cs/);
    data.files["/app/Rules/Conversion.cs"] = file("Survived");
    assert.throws(
        () => checkReport(data, settings),
        /Below 80%.*\n.*Conversion.cs/,
    );
});

test("ambiguous, empty, inconclusive and unsupported reports cannot pass", () => {
    const data = report("Killed");
    data.files["/app/Rules/Policy.cs"] = file("Killed");
    assert.throws(() => checkReport(data, config), /found 2/);
    assert.throws(
        () => checkReport(report("Ignored", "CompileError"), config),
        /No testable/,
    );
    assert.throws(() => checkReport({}, config), /v2 report/);
    for (const status of ["Timeout", "RuntimeError", "Pending", "NewStatus"]) {
        assert.throws(
            () => checkReport(report("Killed", status), config),
            /inconclusive/,
        );
    }
});

test("an unknown profile or extra argument never starts the default suite", () => {
    assert.throws(() => run(["constructor"]), /Expected one/);
    assert.throws(() => run(["recipes", "tdee"]), /Expected one/);
});
