import { describe, expect, it } from 'vitest';

import { DAYS_OF_WEEK } from '../../../../shared/models/goals.data';
import type { MacroPreset } from '../../lib/goals.facade';
import {
    applyMacroPreset,
    areBodyTargetsValid,
    buildDraftRequest,
    calculateMacroPercent,
    changeWeek,
    type GoalsDraft,
    isGoalsDraftValid,
    macrosForDay,
} from './goals-editor.models';

const WEIGHT_LIMIT = 500;
const WAIST_LIMIT = 300;
const LIMIT_STEP = 0.01;
const CALORIES = 2258;
const WEIGHT = 75;
const CLASSIC_PROTEIN_PERCENT = 30;
const CLASSIC_FATS_PERCENT = 30;
const CLASSIC_CARBS_PERCENT = 40;
const CLASSIC_PRESET: MacroPreset = {
    key: 'classic',
    labelKey: 'GOALS_PAGE.MACRO_PRESET_CLASSIC',
    percent: { protein: 0.3, fats: 0.3, carbs: 0.4 },
};

describe('weekly macro plan', () => {
    it('preserves fiber when the energy ratio is undefined', () => {
        const draft = createDraft();
        draft.cyclingEnabled = true;
        draft.scaleMacros = true;
        draft.macros = { protein: 0, carbs: 0, fats: 0, fiber: draft.macros.fiber };
        expect(macrosForDay(draft, 'wednesdayCalories')).toEqual(draft.macros);
    });
    it('rounds a half-hundredth up in the same way as the API', () => {
        const draft = createDraft();
        draft.cyclingEnabled = true;
        draft.scaleMacros = true;
        draft.macros = { protein: 165, fats: 60, carbs: 200, fiber: 10 };
        draft.dayCalories.sundayCalories = 1830;
        const roundedProtein = 150.98;
        expect(macrosForDay(draft, 'sundayCalories').protein).toBe(roundedProtein);
    });

    it('scales the stored macro mix only for the selected day, without changing saved targets', () => {
        const draft = createDraft();
        draft.calories = 2000;
        draft.dayCalories.sundayCalories = 2358;
        draft.dayCalories.saturdayCalories = 0;
        draft.cyclingEnabled = true;
        expect(macrosForDay(draft, 'sundayCalories')).toEqual(draft.macros);
        draft.scaleMacros = true;
        expect(macrosForDay(draft, 'sundayCalories')).toEqual({ protein: 258.48, fats: 88.12, carbs: 132.76, fiber: 11 });
        expect(macrosForDay(draft, 'saturdayCalories')).toEqual({ protein: 0, fats: 0, carbs: 0, fiber: 11 });
        expect(macrosForDay(draft, null)).toEqual(draft.macros);
        expect(buildDraftRequest(draft)).toMatchObject({
            proteinTarget: 220,
            fatTarget: 75,
            carbTarget: 113,
            scaleMacrosWithCalories: true,
        });
        draft.cyclingEnabled = false;
        expect(macrosForDay(draft, 'sundayCalories')).toEqual(draft.macros);
    });

    it('copies days only within their group and resets the full week without changing the base', () => {
        const draft = createDraft();
        draft.dayCalories.sundayCalories = 2358;
        draft.dayCalories.fridayCalories = 0;
        const weekend = changeWeek(draft, 'sundayCalories', 'copy');
        expect(weekend.dayCalories).toEqual({ ...draft.dayCalories, saturdayCalories: 2358 });
        const weekdays = changeWeek(weekend, 'fridayCalories', 'copy');
        expect(Object.values(weekdays.dayCalories)).toEqual([
            0,
            0,
            0,
            0,
            0,
            draft.dayCalories.sundayCalories,
            draft.dayCalories.sundayCalories,
        ]);
        expect(Object.values(changeWeek(weekdays, 'saturdayCalories', 'reset').dayCalories)).toEqual(
            Array.from({ length: 7 }, () => CALORIES),
        );
    });
});

describe('goals page v2 draft calculations', () => {
    it('rejects an overflowing weekly target even when every submitted value is finite', () => {
        const draft = createDraft();
        const large = Number.MAX_VALUE;
        const dayCalories = { ...draft.dayCalories, mondayCalories: large, tuesdayCalories: large };

        expect(isGoalsDraftValid({ ...draft, dayCalories, cyclingEnabled: true })).toBe(false);
        expect(isGoalsDraftValid({ ...draft, dayCalories, cyclingEnabled: false })).toBe(true);
        expect(isGoalsDraftValid({ ...draft, calories: large })).toBe(false);
    });
    it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
        'rejects invalid numeric goals %s in every submitted nutrition field',
        value => {
            const draft = createDraft();
            const invalidDrafts = [
                { ...draft, calories: value },
                { ...draft, water: value },
                ...(['protein', 'fats', 'carbs', 'fiber'] as const).map(key => ({
                    ...draft,
                    macros: { ...draft.macros, [key]: value },
                })),
                ...DAYS_OF_WEEK.map(day => ({ ...draft, dayCalories: { ...draft.dayCalories, [day.key]: value } })),
            ];

            for (const invalid of invalidDrafts) {
                expect(isGoalsDraftValid(invalid)).toBe(false);
            }
        },
    );

    it('permits zero nutrition goals and unset body targets', () => {
        const draft = createDraft();
        draft.calories = 0;
        draft.water = 0;
        draft.macros = { protein: 0, fats: 0, carbs: 0, fiber: 0 };
        draft.bodyTargets = { weight: 0, waist: 0 };
        draft.dayCalories = { ...draft.dayCalories, mondayCalories: 0 };

        expect(isGoalsDraftValid(draft)).toBe(true);
        expect(buildDraftRequest(draft)).toEqual(
            expect.objectContaining({
                dailyCalorieTarget: 0,
                waterGoal: 0,
                desiredWeightKg: null,
                desiredWaistCm: null,
                mondayCalories: 0,
            }),
        );
    });

    it('keeps canonical body limits in the complete draft validation', () => {
        const draft = createDraft();
        expect(isGoalsDraftValid({ ...draft, bodyTargets: { weight: WEIGHT_LIMIT + LIMIT_STEP, waist: 0 } })).toBe(false);
        expect(isGoalsDraftValid({ ...draft, bodyTargets: { weight: 0, waist: WAIST_LIMIT + LIMIT_STEP } })).toBe(false);
        expect(isGoalsDraftValid({ ...draft, bodyTargets: { weight: WEIGHT_LIMIT, waist: WAIST_LIMIT } })).toBe(true);
    });

    it.each([
        [0, 0, true],
        [WEIGHT_LIMIT, WAIST_LIMIT, true],
        [WEIGHT_LIMIT + LIMIT_STEP, WAIST_LIMIT, false],
        [WEIGHT_LIMIT, WAIST_LIMIT + LIMIT_STEP, false],
        [-1, 0, false],
        [0, -1, false],
        [Number.NaN, 0, false],
        [0, Number.POSITIVE_INFINITY, false],
    ])('validates canonical body limits for weight %s and waist %s', (weight, waist, expected) => {
        expect(areBodyTargetsValid({ weight, waist })).toBe(expected);
    });
});

describe('goal preset and target conversion', () => {
    it('recalculates macros from the selected preset and preserves fiber', () => {
        const result = applyMacroPreset(createDraft(), CLASSIC_PRESET);

        expect(result.preset).toBe('classic');
        expect(result.macros).toEqual({ protein: 169.35, fats: 75.27, carbs: 225.8, fiber: 11 });
    });

    it('calculates the displayed calorie ratio from current draft values', () => {
        const result = applyMacroPreset(createDraft(), CLASSIC_PRESET);

        expect(calculateMacroPercent('protein', result.macros.protein, result.calories)).toBe(CLASSIC_PROTEIN_PERCENT);
        expect(calculateMacroPercent('fats', result.macros.fats, result.calories)).toBe(CLASSIC_FATS_PERCENT);
        expect(calculateMacroPercent('carbs', result.macros.carbs, result.calories)).toBe(CLASSIC_CARBS_PERCENT);
    });

    it('retains a fractional percentage when reading a custom target', () => {
        const protein = 152.5;
        const calories = 2000;
        const percentage = 30.5;
        expect(calculateMacroPercent('protein', protein, calories)).toBe(percentage);
    });

    it('sends unset body targets as null', () => {
        const request = buildDraftRequest(createDraft());

        expect(request.desiredWeightKg).toBe(WEIGHT);
        expect(request.desiredWaistCm).toBeNull();
    });
});

function createDraft(): GoalsDraft {
    return {
        calories: CALORIES,
        macros: { protein: 220, fats: 75, carbs: 113, fiber: 11 },
        preset: 'custom',
        water: 2000,
        incompleteNumbers: new Set(),
        bodyTargets: { weight: WEIGHT, waist: 0 },
        invalidBodyTargets: { weight: false, waist: false },
        cyclingEnabled: false,
        scaleMacros: false,
        weekUnconfigured: false,
        dayCalories: {
            mondayCalories: CALORIES,
            tuesdayCalories: CALORIES,
            wednesdayCalories: CALORIES,
            thursdayCalories: CALORIES,
            fridayCalories: CALORIES,
            saturdayCalories: CALORIES,
            sundayCalories: CALORIES,
        },
    };
}
