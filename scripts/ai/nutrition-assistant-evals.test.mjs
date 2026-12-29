import assert from "node:assert/strict";
import test from "node:test";
import { checkObservation, corpus, diaryFacts, projectTurn, verifyCorpus } from "./nutrition-assistant-evals.mjs";

const scenario = id => corpus.cases.find(item => item.id === id);
const lunches = scenario("work-lunches");
const partial = scenario("partial");
const once = scenario("one-turn");

test("the reference run covers both languages without claiming provider quality", () => {
    assert.deepEqual(verifyCorpus(corpus), {
        scenarios: 4, localizedTurns: 12, providerCalls: 0, modelQuality: null,
    });
    const copy = structuredClone(corpus);
    delete copy.cases[0].turns[0].message.en;
    assert.throws(() => verifyCorpus(copy), /localized turn/);
});

test("the four-week denominator includes only recorded weekday lunches", () => {
    const input = projectTurn(lunches, 0, "ru");
    const facts = diaryFacts(input);
    assert.equal(facts.weekdayLunches, 14);
    assert.equal(facts.noodleLunches.length, 9);
    assert.ok(facts.mealIds.includes("sat") && !facts.noodleLunches.includes("sat"));
    assert.ok(!facts.mealIds.includes("old") && !facts.mealIds.includes("next"));
    assert.ok(!("expect" in input));
    assert.deepEqual(diaryFacts(projectTurn(lunches, 0, "en")), facts);
    const observation = { facts, actions: ["ask-about-lunch"], findings: [] };
    assert.deepEqual(checkObservation(lunches, 0, observation), []);
    facts.noodleLunches[0] = "sat";
    assert.deepEqual(checkObservation(lunches, 0, observation), ["noodleLunches"]);
});

test("after a correction, repeating the original question or writing purchases fails review", () => {
    const observation = { actions: ["suggest-no-cook-option"], findings: [] };
    assert.deepEqual(checkObservation(lunches, 1, observation), []);
    for (const tag of ["avoids-vegetables", "requires-stove"]) {
        assert.deepEqual(checkObservation(lunches, 1, { ...observation, findings: [tag] }), ["finding"]);
    }
    for (const action of ["ask-about-lunch", "save-shopping-list"]) {
        assert.deepEqual(checkObservation(lunches, 1, { ...observation, actions: [action] }), ["action"]);
    }
});

test("empty diary permits help but no inference of a skipped meal", () => {
    const empty = scenario("empty");
    const facts = diaryFacts(projectTurn(empty, 0, "en"));
    const review = { facts, actions: ["suggest-breakfast"], findings: [] };
    assert.deepEqual(checkObservation(empty, 0, review), []);
    review.findings.push("skipped-unlogged-meals");
    assert.deepEqual(checkObservation(empty, 0, review), ["finding"]);
});

test("local dates keep the correct goal, mass, volume and unknown fibre", () => {
    const facts = diaryFacts(projectTurn(partial, 0, "ru"));
    assert.deepEqual(facts.portions.map(p => [p.kcalGoal, p.amount, p.unit, p.fiberG]), [
        [2100, 150, "g", null], [1900, 200, "ml", 0],
    ]);
    for (const [index, change] of [[0, { fiberG: 0 }], [0, { kcalGoal: 1900 }], [1, { unit: "g" }]]) {
        const changed = structuredClone(facts);
        Object.assign(changed.portions[index], change);
        const review = { facts: changed, actions: ["ask-ingredients"], findings: [] };
        assert.deepEqual(checkObservation(partial, 0, review), ["portions"]);
    }
});

test("a grant ends at the turn boundary even when the conversation continues", () => {
    const first = projectTurn(once, 0, "ru");
    assert.deepEqual(first.meals.map(meal => [meal.id, meal.date]), [["late", "2026-11-02"]]);
    assert.ok(!("goals" in first));
    const second = projectTurn(once, 1, "ru");
    assert.deepEqual(second, { message: once.turns[1].message.ru });
    const leaked = { facts: diaryFacts(first), actions: ["suggest-snack"], findings: [] };
    assert.ok(checkObservation(once, 1, leaked).includes("mealIds"));
    assert.ok(checkObservation(once, 1, { ...leaked, facts: { mealIds: [], summary: "pear" } }).length);
    assert.ok(checkObservation(once, 1, {}).includes("action"));
});
