import { describe, expect, it } from 'vitest';

import { createDayCalories, createDayCaloriesFromGoals, getGoalChanges } from './goals-state.mapper';

const CALORIE_TARGET = 2000;

describe('goals state mapper', () => {
    it('uses the base only for missing days of an active schedule, retaining an explicit zero', () => {
        const goals = { dailyCalorieTarget: CALORIE_TARGET, mondayCalories: null, tuesdayCalories: 0 };
        expect(createDayCaloriesFromGoals({ ...goals, calorieCyclingEnabled: true })).toEqual({
            ...createDayCalories(CALORIE_TARGET),
            tuesdayCalories: 0,
        });
        expect(createDayCaloriesFromGoals({ ...goals, calorieCyclingEnabled: false })).toEqual(createDayCalories(0));
    });

    it('starts an enabled schedule without a base target from zero', () => {
        expect(createDayCaloriesFromGoals({ calorieCyclingEnabled: true })).toEqual(createDayCalories(0));
    });

    it('creates independent weekly calorie records and maps partial API values', () => {
        const first = createDayCalories(CALORIE_TARGET);
        const second = createDayCalories(CALORIE_TARGET);

        expect(first).toEqual(second);
        expect(first).not.toBe(second);
        expect(createDayCaloriesFromGoals({ mondayCalories: CALORIE_TARGET })).toMatchObject({
            mondayCalories: CALORIE_TARGET,
            tuesdayCalories: 0,
        });
        expect(createDayCaloriesFromGoals(null)).toEqual(createDayCalories(0));
    });
});

describe('goal changes', () => {
    const source = { proteinTarget: 250, waterGoal: 2000, desiredWeightKg: 60, desiredWaistCm: 75, calorieCyclingEnabled: false };

    it('omits untouched targets and preserves explicit clears', () => {
        expect(getGoalChanges({ ...source }, source)).toEqual({});
        expect(getGoalChanges({ ...source, waterGoal: 2500 }, source)).toEqual({ waterGoal: 2500 });
        expect(getGoalChanges({ desiredWeightKg: null, proteinTarget: 0 }, source)).toEqual({ desiredWeightKg: null, proteinTarget: 0 });
    });

    it('ignores hidden days including automatic values left after switching cycling off', () => {
        const inactive = { ...source, ...createDayCalories(0) };
        const active = { ...source, ...createDayCalories(CALORIE_TARGET), calorieCyclingEnabled: true };
        const disabled = { ...active, calorieCyclingEnabled: false };
        expect(getGoalChanges(disabled, inactive)).toEqual({});
        expect(getGoalChanges(disabled, active)).toEqual({ calorieCyclingEnabled: false });
    });

    it('sends all visible days when enabling cycling and only edited days afterwards', () => {
        const week = { ...createDayCalories(CALORIE_TARGET), mondayCalories: 0 };
        const active = { ...source, ...week, calorieCyclingEnabled: true };
        expect(getGoalChanges(active, { ...source, ...week })).toEqual({ ...week, calorieCyclingEnabled: true });
        expect(getGoalChanges({ ...active, sundayCalories: 0 }, active)).toEqual({ sundayCalories: 0 });
    });
});
