import { describe, expect, it } from 'vitest';

import { createDayCalories } from '../../lib/goals-state.mapper';
import { type GoalsDraft, macrosForDay } from './goals-editor.models';
import { recalculateGoals, type RecalculationAction } from './goals-recalculation';

const SAVED_DAY_CALORIES = 2400;
const BASE_GOALS: GoalsDraft = {
    calories: 2208,
    macros: { protein: 200, fats: 88.89, carbs: 100, fiber: 13 },
    preset: 'custom',
    water: 2500,
    incompleteNumbers: new Set(),
    bodyTargets: { weight: 75, waist: 80 },
    invalidBodyTargets: { weight: false, waist: false },
    cyclingEnabled: false,
    scaleMacros: true,
    weekUnconfigured: false,
    dayCalories: createDayCalories(SAVED_DAY_CALORIES),
};
const ACTIONS: RecalculationAction[] = ['target', 'fit', 'protein', 'fats', 'carbs'];

describe('one-off calorie and macro recalculation', () => {
    it('fits the actual macro mix to the calorie goal without changing the starting grams', () => {
        const original = structuredClone(BASE_GOALS);
        const result = recalculateGoals(original, 'fit');

        expect(result).toEqual({ ...BASE_GOALS, macros: { protein: 220.8, fats: 98.13, carbs: 110.4, fiber: 13 } });
        expect(original).toEqual(BASE_GOALS);
        expect(recalculateGoals(BASE_GOALS, 'target')).toEqual({ ...BASE_GOALS, calories: 2000 });
    });

    it('applies the same rounding as the weekly plan, including half hundredths', () => {
        const draft = { ...BASE_GOALS, calories: 1830, macros: { protein: 165, fats: 60, carbs: 200, fiber: 13 } };
        const week = { ...draft, cyclingEnabled: true, dayCalories: createDayCalories(draft.calories) };

        expect(recalculateGoals(draft, 'fit')?.macros).toEqual(macrosForDay(week, 'fridayCalories'));
        const protein = 150.98;
        expect(recalculateGoals(draft, 'fit')?.macros.protein).toBe(protein);
    });

    it.each([
        { key: 'protein', grams: 252 },
        { key: 'fats', grams: 112 },
        { key: 'carbs', grams: 152 },
    ] as const)('assigns the remaining energy to $key alone and clears the preset', ({ key, grams }) => {
        const draft: GoalsDraft = { ...BASE_GOALS, preset: 'balancedGym' };
        expect(recalculateGoals(draft, key)).toEqual({ ...BASE_GOALS, macros: { ...draft.macros, [key]: grams } });
    });

    it('uses the unrounded energy of fixed nutrients when reducing a single macro', () => {
        const draft = { ...BASE_GOALS, calories: 1700, macros: { ...BASE_GOALS.macros, fats: 88.92 } };
        expect(recalculateGoals(draft, 'carbs')).toEqual({ ...draft, macros: { ...draft.macros, carbs: 24.93 } });
    });

    it('allows reducing a nutrient to zero but rejects negative grams even if they round to zero', () => {
        const draft = { ...BASE_GOALS, calories: 1600 };
        expect(recalculateGoals(draft, 'carbs')).toBeNull();
        const exact = { ...draft, calories: 1600.01 };
        expect(recalculateGoals(exact, 'carbs')).toEqual({ ...exact, macros: { ...exact.macros, carbs: 0 } });
    });

    it('can derive a missing target but does not zero existing grams', () => {
        const empty = { ...BASE_GOALS, calories: 0 };
        expect(recalculateGoals(empty, 'target')).toEqual({ ...BASE_GOALS, calories: 2000 });
        expect(recalculateGoals(empty, 'fit')).toBeNull();
        expect(recalculateGoals(empty, 'fats')).toBeNull();
    });

    it('accepts a single allocation without inventing proportions or erasing calories for an empty mix', () => {
        const empty = { ...BASE_GOALS, macros: { protein: 0, fats: 0, carbs: 0, fiber: 13 } };
        expect(recalculateGoals(empty, 'fit')).toBeNull();
        expect(recalculateGoals(empty, 'target')).toBeNull();
        expect(recalculateGoals(empty, 'protein')).toEqual({ ...empty, macros: { ...empty.macros, protein: 552 } });
    });
});

describe('recalculation guards', () => {
    it.each(ACTIONS)('rejects %s for a weekly plan, an already balanced day or an invalid draft', action => {
        expect(recalculateGoals({ ...BASE_GOALS, cyclingEnabled: true }, action)).toBeNull();
        expect(recalculateGoals({ ...BASE_GOALS, calories: 2000 }, action)).toBeNull();
        expect(recalculateGoals({ ...BASE_GOALS, incompleteNumbers: new Set(['carbs']) }, action)).toBeNull();
        expect(recalculateGoals({ ...BASE_GOALS, calories: -1 }, action)).toBeNull();
        expect(recalculateGoals({ ...BASE_GOALS, macros: { ...BASE_GOALS.macros, protein: Number.MAX_VALUE } }, action)).toBeNull();
    });
});
