import { describe, expect, it } from 'vitest';

import { calendarDate } from '../../../shared/models/semantics/date-value';
import type { TdeeTracking } from '../../../shared/models/tdee-insight.data';
import { balanceScale, compareEnergy, FULL_SCALE, tdeePeriod, trackingProgress, trackingUnit } from './tdee-tracking';

const tracking: TdeeTracking = {
    endDate: calendarDate('2024-03-01'),
    nutritionDays: [true, false, true],
    weightCounts: [2, 0, 1],
    requiredNutritionDays: 2,
    requiredWeightEntries: 3,
    requiredWeightSpanDays: 2,
};

describe('energy expenditure over the selected days', () => {
    it('keeps the inclusive calendar window over leap day', () => {
        const period = tdeePeriod(tracking, 'en-US');
        expect(period).toContain('Feb 28');
        expect(period).toContain('Mar 1');
        expect(tdeePeriod({ ...tracking, endDate: calendarDate('2025-02-29') }, 'en-US')).toBe('');
    });
    it('counts entries individually but marks each date only once', () => {
        const progress = trackingProgress(tracking);
        expect(progress).toMatchObject({ foodLeft: 0, weightLeft: 0, needsSpan: false });
        expect(progress?.rows).toEqual([
            expect.objectContaining({ id: 'food', days: [true, false, true], count: 2 }),
            expect.objectContaining({ id: 'weight', days: [true, false, true], count: 3 }),
        ]);
        expect(trackingProgress({ ...tracking, weightCounts: [0, 2, 1] })?.needsSpan).toBe(true);
    });
    it('distinguishes empty history from unavailable or inconsistent history', () => {
        expect(trackingProgress(null)).toBeNull();
        expect(trackingProgress({ ...tracking, weightCounts: [0] })).toBeNull();
        expect(trackingProgress({ ...tracking, weightCounts: [0, 0, 0], nutritionDays: [false, false, false] })).toMatchObject({
            foodLeft: 2,
            weightLeft: 3,
            needsSpan: true,
        });
    });
    it.each([
        { count: 1, form: 'ONE' },
        { count: 2, form: 'FEW' },
        { count: 11, form: 'MANY' },
        { count: 21, form: 'ONE' },
        { count: 23, form: 'FEW' },
    ])('localizes $count measurements', ({ count, form }) => {
        expect(trackingUnit(count, 'ru', 'weight')).toBe(`TDEE_CARD.ENTRIES.${form}`);
    });
    it.each([
        { goal: 2300, expenditure: 2300 },
        { goal: 2258, expenditure: 2243 },
        { goal: 550, expenditure: 6000 },
        { goal: 5000, expenditure: 850 },
    ])('fits the goal $goal and expenditure $expenditure on the same scale', ({ goal, expenditure }) => {
        const scale = balanceScale(goal, expenditure);
        expect(scale.min).toBeLessThanOrEqual(Math.min(goal, expenditure));
        expect(scale.max).toBeGreaterThanOrEqual(Math.max(goal, expenditure));
        expect(Number.isInteger(scale.intervals)).toBe(true);
        expect(scale.percent).toBeGreaterThan(0);
        expect(scale.percent).toBeLessThan(FULL_SCALE);
    });
    it('compares the same rounded numbers as the labels', () => {
        const goal = 2258.1;
        const estimated = 2258.4;
        expect(compareEnergy(goal, estimated)).toMatchObject({ amount: 0, goalKey: 'TDEE_CARD.GOAL_EQUAL' });
    });
});
