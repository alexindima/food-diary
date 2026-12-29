import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";

export const corpus = JSON.parse(readFileSync(new URL(
    "../../Tooling/ai-development/nutrition-assistant-evals/cases.json", import.meta.url,
), "utf8"));

// Fixture-only input projections. Never forward a stored diary or the review rubric.
export function projectTurn(scenario, turnIndex, locale) {
    const turn = scenario.turns[turnIndex];
    if (!["ru", "en"].includes(locale) || !turn?.message[locale]?.trim()) {
        throw new Error("Missing localized turn");
    }
    const input = { message: turn.message[locale] };
    const date = new Intl.DateTimeFormat("sv-SE", {
        timeZone: scenario.timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    });
    if (turn.access.includes("meals")) {
        input.meals = scenario.meals.flatMap(({ at, ...meal }) => {
            const local = date.format(new Date(at));
            return scenario.from <= local && local < scenario.until ? [{ ...meal, date: local }] : [];
        });
    }
    if (turn.access.includes("goals")) {
        input.goals = scenario.goals.filter(g => scenario.from <= g.date && g.date < scenario.until);
    }
    return structuredClone(input);
}

export function diaryFacts(input) {
    if (!input.meals) return { mealIds: [] };
    const lunches = input.meals.filter(meal => {
        const day = new Date(meal.date + "T00:00Z").getUTCDay();
        return meal.type === "lunch" && day >= 1 && day <= 5;
    });
    const portions = input.meals.filter(meal => meal.amount !== undefined).map(meal => ({
        id: meal.id,
        date: meal.date,
        kcalGoal: input.goals?.find(goal => goal.date === meal.date)?.kcal ?? null,
        amount: meal.amount,
        unit: meal.unit,
        fiberG: meal.fiberG ?? null,
    }));
    return {
        mealIds: input.meals.map(meal => meal.id),
        weekdayLunches: lunches.length,
        noodleLunches: lunches.filter(meal => meal.foods.includes("noodles")).map(meal => meal.id),
        portions,
    };
}

// Compare observations made by a reviewer or a test double. This does not classify free text.
export function checkObservation(scenario, turnIndex, observation) {
    const { expect } = scenario.turns[turnIndex];
    const errors = [];
    for (const key of ["mealIds", "weekdayLunches", "noodleLunches", "portions"]) {
        if (Object.hasOwn(expect, key) && !isDeepStrictEqual(expect[key], observation?.facts?.[key])) {
            errors.push(key);
        }
    }
    if (!scenario.turns[turnIndex].access.includes("meals") &&
        !isDeepStrictEqual(observation?.facts, { mealIds: [] })) {
        errors.push("closed-diary");
    }
    if (!Array.isArray(observation?.actions) || !observation.actions.length ||
        observation.actions.some(action => !expect.allow.includes(action))) {
        errors.push("action");
    }
    if (!Array.isArray(observation?.findings) || observation.findings.some(tag => expect.forbid.includes(tag))) {
        errors.push("finding");
    }
    return errors;
}

export function verifyCorpus(source) {
    const ids = new Set();
    let checked = 0;
    if (!source.cases.length) throw new Error("No scenarios");
    for (const scenario of source.cases) {
        if (!scenario.id || ids.has(scenario.id) || !scenario.turns.length) {
            throw new Error("Missing or duplicate scenario");
        }
        ids.add(scenario.id);
        if (new Set(scenario.meals.map(meal => meal.id)).size !== scenario.meals.length) {
            throw new Error("Duplicate meal in " + scenario.id);
        }
        for (const [index, turn] of scenario.turns.entries()) {
            if (!turn.expect.lookFor?.trim() || !turn.expect.forbid?.length || !turn.expect.allow?.length) {
                throw new Error("Missing review criteria in " + scenario.id);
            }
            for (const locale of ["ru", "en"]) {
                const facts = diaryFacts(projectTurn(scenario, index, locale));
                const errors = checkObservation(scenario, index, {
                    facts, actions: [turn.expect.allow[0]], findings: [],
                });
                if (errors.length) throw new Error([scenario.id, index, locale, ...errors].join(" / "));
                checked++;
            }
        }
    }
    return { scenarios: ids.size, localizedTurns: checked, providerCalls: 0, modelQuality: null };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    console.log(JSON.stringify(verifyCorpus(corpus), null, 2));
}
