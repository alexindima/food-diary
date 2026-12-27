import { describe, expect, it } from 'vitest';

import { formatDateInputValue } from '../../../shared/lib/local-date.utils';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import type { StatisticsSummary } from '../models/statistics.data';
import type { StatisticsMetric, StatisticsReport } from '../models/statistics-report';
import { addCalendarDays } from './statistics-data-mapper';
import {
    buildStatisticsDays,
    buildStatisticsMeasures,
    buildStatisticsReport,
    INITIAL_SELECTION,
    type StatisticsSelection,
} from './statistics-report.mapper';

const goal = { first: 1800, later: 2200 };
const water = { morning: 300, noon: 200, total: 500 };
const weekDays = 7;
const missingEvery = 3;
const firstWeekCalories = 1600;
const averageCalories = 1000;
const start = new Date('2026-06-01T00:00:00');
const meal = { type: 'Lunch', mealCount: 1, calories: 2000, proteins: 125, fats: 60, carbs: 230, fiber: 25 };

function hasMeal(kcal: number | null): kcal is number {
    return kcal !== null && kcal > 0;
}

function journal(values: Array<number | null>): StatisticsSummary {
    return {
        nutrition: values.map((kcal, i) => ({
            dateFrom: addCalendarDays(start, i),
            dateTo: addCalendarDays(start, i),
            totalCalories: kcal ?? 0,
            averageProteins: 0,
            averageFats: 0,
            averageCarbs: 0,
            averageFiber: 0,
            totalProteins: hasMeal(kcal) ? meal.proteins : 0,
            totalFats: hasMeal(kcal) ? meal.fats : 0,
            totalCarbs: hasMeal(kcal) ? meal.carbs : 0,
            totalFiber: hasMeal(kcal) ? meal.fiber : 0,
            trackedDayCount: kcal === null ? 0 : 1,
        })),
        days: values.map((kcal, i) => ({
            date: formatDateInputValue(addCalendarDays(start, i)),
            calorieGoal: i === 0 ? goal.first : goal.later,
            proteinGoal: 110,
            fatGoal: 60,
            carbGoal: 230,
            fiberGoal: null,
            waterGoalMl: 1800,
            meals: hasMeal(kcal) ? [{ ...meal, calories: kcal }] : [],
            waterMl: i === 1 ? water.total : null,
            waterByTimeMl: [0, water.morning, water.noon, 0, 0],
        })),
        weight: [],
        waist: [],
    };
}
function report(
    values: Array<number | null>,
    metric: StatisticsMetric = 'macros',
    selection: StatisticsSelection = INITIAL_SELECTION,
    prior: StatisticsSummary | null = null,
): StatisticsReport {
    const range = { start, end: addCalendarDays(start, values.length - 1) };
    const days = buildStatisticsDays(range, journal(values), prior, null);
    return buildStatisticsReport({ days, selection, metric, mode: 'bars', compare: true, comparisonAvailable: prior !== null });
}
describe('Historical calorie targets', () => {
    it('includes an explicitly scheduled zero in the calorie average without changing missing nutrient goals', () => {
        const summary = journal([meal.calories, meal.calories, meal.calories]);
        const targets = [meal.calories, 0, goal.later];
        const average = 1400;
        summary.days = summary.days?.map((day, index) => ({ ...day, calorieGoal: targets[index] ?? null, fiberGoal: 0 }));
        const range = { start, end: addCalendarDays(start, targets.length - 1) };
        const days = buildStatisticsDays(range, summary, null, null);
        const result = buildStatisticsReport({
            days,
            selection: INITIAL_SELECTION,
            metric: 'calories',
            mode: 'bars',
            compare: false,
            comparisonAvailable: false,
        });
        expect(result.buckets.map(bucket => bucket.goals.calories)).toEqual(targets);
        expect(result.overall.goals).toMatchObject({ calories: average, fiber: null });
    });

    it('includes scaled zero gram targets in the average on logged days with a scheduled zero', () => {
        const summary = journal([meal.calories, meal.calories]);
        summary.days = summary.days?.map((day, index) =>
            index === 0 ? day : { ...day, calorieGoal: 0, proteinGoal: 0, fatGoal: 0, carbGoal: 0, fiberGoal: 0, waterGoalMl: 0 },
        );
        const days = buildStatisticsDays({ start, end: addCalendarDays(start, 1) }, summary, null, null);
        const result = buildStatisticsReport({
            days,
            selection: INITIAL_SELECTION,
            metric: 'protein',
            mode: 'line',
            compare: false,
            comparisonAvailable: false,
        });
        expect(result.selected.goals).toEqual({ calories: 0, protein: 0, fat: 0, carbs: 0, fiber: null, water: null });
        expect(result.overall.goals).toMatchObject({ protein: 55, fat: 30, carbs: 115 });
    });

    it('preserves missing and fixed gram targets on an empty day even when calories are scheduled at zero', () => {
        const summary = journal([null]);
        summary.days = summary.days?.map(day => ({ ...day, calorieGoal: 0, proteinGoal: null, fatGoal: 0 }));
        const [day] = buildStatisticsDays({ start, end: start }, summary, null, null);
        expect(day?.today.goals).toMatchObject({ calories: 0, protein: null, fat: 0, carbs: 230 });
        expect(day?.today.values.protein).toBeNull();
    });
});

describe('Daily statistics projections', () => {
    it('compares consumption with targets on the same logged dates and preserves an actual zero', () => {
        const result = report([meal.calories, null, 0]);
        expect(result.overall).toMatchObject({
            tracked: 2,
            days: 3,
            values: { calories: 1000, water: 500 },
            goals: { calories: 2000, fiber: null },
            parts: [0, averageCalories, 0, 0, 0],
        });
        expect(result.buckets[1]?.values.calories).toBeNull();
        expect(result.selected).toMatchObject({ values: { calories: 0 }, tracked: 1 });
        expect(result.previousPeriod.average).toBeNull();
        expect(result.compare).toBe(false);
    });
    it('uses meal nutrients and separate water times even on days with no meals', () => {
        const values = [null, null, meal.calories];
        expect(report(values, 'protein').selected.parts).toEqual([0, meal.proteins, 0, 0, 0]);
        expect(report(values, 'fat').selected.parts).toEqual([0, meal.fats, 0, 0, 0]);
        expect(report(values, 'water').selected.parts).toEqual([0, water.morning, water.noon, 0, 0]);
        expect(report(values, 'water').selectedIndex).toBe(1);
    });
    it.each([
        { count: 7, grain: 'day' },
        { count: 32, grain: 'day' },
        { count: 92, grain: 'week' },
        { count: 184, grain: 'fortnight' },
        { count: 366, grain: 'month' },
    ])('partitions $count days by $grain without adding or losing days', ({ count, grain }) => {
        const values = Array.from({ length: count }, (_, i) => (i % missingEvery === 0 ? null : meal.calories));
        const result = report(values);
        expect(result.grain).toBe(grain);
        expect(result.buckets.reduce((sum, item) => sum + item.days, 0)).toBe(count);
        for (const bucket of result.buckets) {
            expect(bucket.values.calories).toBe(bucket.tracked > 0 ? meal.calories : null);
        }
        expect(result.weekdays.days + result.weekends.days).toBe(count);
    });
    it.each([{ count: 92 }, { count: 184 }, { count: 366 }])(
        'keeps planned goals through empty groups over $count days without inventing entries',
        ({ count }) => {
            const values = Array.from({ length: count }, (_, i) => (i === count - 1 ? meal.calories : null));
            const result = report(values, 'protein');
            const empty = result.buckets.filter(bucket => bucket.tracked === 0);
            expect(empty.length).toBeGreaterThan(1);
            for (const bucket of empty) {
                expect(bucket.values.protein).toBeNull();
                expect(bucket.goals).toMatchObject({ protein: 110, water: 1800, fiber: null });
            }
            const firstDays = empty[0]?.days ?? 1;
            expect(empty[0]?.goals.calories).toBeCloseTo((goal.first + (firstDays - 1) * goal.later) / firstDays);
            expect(result.overall.goals.calories).toBe(goal.later);
        },
    );
    it('compares equal periods, drills into a week and keeps the overall cards scoped to the entire period', () => {
        const values = Array.from({ length: 60 }, (_, i) => (i < weekDays ? firstWeekCalories : meal.calories));
        const result = report(values, 'calories', { index: null, drillIndex: 0, mean: true }, journal(values.map(() => goal.first)));
        expect(result.drilled).toBe(true);
        expect(result.buckets).toHaveLength(weekDays);
        expect(result.selected.values.calories).toBe(firstWeekCalories);
        expect(result.overall.days).toBe(values.length);
        expect(result.previousPeriod).toMatchObject({ days: 7, average: 1800 });
        expect(result.compare).toBe(true);
    });
    it('keeps days without measurements empty even between two known weights', () => {
        const firstWeight = 80;
        const summary = journal([null, null, null, null]);
        summary.weight = ['2026-06-01', '2026-06-03'].map((day, i) => ({
            startDate: calendarDate(day),
            endDate: calendarDate(day),
            averageWeightKg: firstWeight + i,
        }));
        const range = { start, end: addCalendarDays(start, summary.nutrition.length - 1) };
        expect(buildStatisticsMeasures(buildStatisticsDays(range, summary, null, null), summary)).toEqual({
            weight: [firstWeight, null, firstWeight + 1, null],
            waist: [null, null, null, null],
            water: [null, water.total, null, null],
        });
    });
});

describe('Statistics for partial and legacy diaries', () => {
    it('uses meals and energy when older summaries omit the tracked day count', () => {
        const summary = journal([0, meal.calories, null]);
        delete summary.days;
        for (const day of summary.nutrition) {
            delete day.trackedDayCount;
        }
        const first = summary.nutrition.at(0);
        if (first === undefined) {
            throw new Error('Missing first daily entry');
        }
        first.mealCount = 1;
        const days = buildStatisticsDays({ start, end: addCalendarDays(start, 2) }, summary, null, null);
        const legacy = buildStatisticsReport({
            days,
            selection: { ...INITIAL_SELECTION, mean: true },
            mode: 'line',
            metric: 'protein',
            compare: false,
            comparisonAvailable: false,
        });
        expect(legacy.overall.tracked).toBe(2);
        expect(legacy.selected.values.protein).toBe(meal.proteins / 2);
        expect(legacy.selected.parts).toEqual([]);
    });

    it('preserves unknown meal types in Other and joins waist measurements by date', () => {
        const summary = journal([meal.calories]);
        const entry = summary.days?.at(0);
        if (entry === undefined) {
            throw new Error('Missing daily detail');
        }
        entry.meals = [{ ...meal, type: 'Custom' }];
        const date = calendarDate(entry.date);
        const waist = 73;
        summary.waist = [{ startDate: date, endDate: date, averageCircumferenceCm: waist }];
        const days = buildStatisticsDays({ start, end: start }, summary, null, null);
        expect(buildStatisticsMeasures(days, summary).waist).toEqual([waist]);
        const result = buildStatisticsReport({
            days,
            selection: INITIAL_SELECTION,
            metric: 'calories',
            mode: 'bars',
            compare: false,
            comparisonAvailable: false,
        });
        expect(result.selected.parts).toEqual([0, 0, 0, 0, meal.calories]);
    });
});
