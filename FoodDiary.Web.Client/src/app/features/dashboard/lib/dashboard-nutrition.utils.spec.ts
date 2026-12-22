import { signal } from '@angular/core';
import { describe, expect, it } from 'vitest';

import { nutritionMealFixture } from '../../../../testing/nutrition-details.fixtures';
import type { DashboardSnapshot, DashboardStatistics } from '../../../shared/models/dashboard.data';
import type { Meal } from '../../../shared/models/meal.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import {
    buildDaySummaryMeals,
    createMealPreviewSignal,
    createMealRingSignal,
    createNutrientBarsSignal,
    placeholderIcon,
    placeholderLabel,
} from './dashboard-nutrition.utils';

const BAR_COUNT = 4;
const CALORIES = 2000;
const PROTEIN = 100;
const FATS = 70;
const CARBS = 250;
const FIBER = 25;
const PROTEIN_GOAL = 120;
const FAT_GOAL = 80;
const CARB_GOAL = 300;
const FIBER_GOAL = 30;
const WEEKLY_CALORIE_GOAL = 14000;
const DAILY_CONSUMED = 1500;
const WEEKLY_CONSUMED = 10000;

function buildSnapshot(
    overrides: { statistics: Partial<DashboardStatistics> } & Partial<Omit<DashboardSnapshot, 'statistics'>>,
): DashboardSnapshot {
    const { statistics: statsOverrides, ...rest } = overrides;
    const stats: DashboardStatistics = {
        totalCalories: 0,
        averageProteins: 0,
        averageFats: 0,
        averageCarbs: 0,
        averageFiber: 0,
        ...statsOverrides,
    };
    return {
        date: '2026-03-15',
        dateTo: '2026-03-15',
        dailyGoal: 0,
        weeklyCalorieGoal: 0,
        weeklyCalories: [],
        weight: { latest: null, previous: null, desiredWeightKg: null },
        waist: { latest: null, previous: null, desiredWaistCm: null },
        meals: { items: [], total: 0 },
        ...rest,
        statistics: stats,
    };
}

describe('dashboard-nutrition.utils', () => {
    registerPlaceholderTests();
    registerNutrientSignalTests();
    registerMealRingTests();
    registerMealPreviewTests();
});

describe('Day summary meal timeline', () => {
    it('localizes real times and orders chronologically without reordering the source', () => {
        const breakfast = nutritionMealFixture({ id: 'a', date: new Date('2026-10-28T08:05:00').toISOString(), mealType: 'Breakfast' });
        const dinner = nutritionMealFixture({ id: 'b', date: new Date('2026-10-28T20:15:00').toISOString(), mealType: 'DINNER' });
        const meals = [dinner, breakfast];
        const summary = buildDaySummaryMeals(meals, 'ru', key => `ru:${key}`);
        expect(summary).toMatchObject([
            { name: 'ru:MEAL_CARD.MEAL_TYPES.BREAKFAST', time: '08:05', icon: 'sun', calories: 200, protein: 10 },
            { name: 'ru:MEAL_CARD.MEAL_TYPES.DINNER', time: '20:15', icon: 'moon' },
        ]);
        expect(meals).toEqual([dinner, breakfast]);
    });

    it('preserves a manual meal without inventing an ingredient breakdown', () => {
        const meal = nutritionMealFixture({ mealType: null, isNutritionAutoCalculated: false, totalCalories: 0, totalProteins: 0 });
        expect(buildDaySummaryMeals([meal], 'en', key => key)).toMatchObject([
            { name: 'MEAL_CARD.MEAL_TYPES.OTHER', calories: 0, products: [] },
        ]);
    });
});

function registerPlaceholderTests(): void {
    describe('placeholderIcon', () => {
        it('should return correct icon for BREAKFAST', () => {
            expect(placeholderIcon('BREAKFAST')).toBe('wb_sunny');
        });

        it('should return correct icon for LUNCH', () => {
            expect(placeholderIcon('LUNCH')).toBe('lunch_dining');
        });

        it('should return correct icon for DINNER', () => {
            expect(placeholderIcon('DINNER')).toBe('nights_stay');
        });

        it('should return correct icon for SNACK', () => {
            expect(placeholderIcon('SNACK')).toBe('cookie');
        });

        it('should return correct icon for OTHER', () => {
            expect(placeholderIcon('OTHER')).toBe('more_horiz');
        });

        it('should return default icon for unknown slot', () => {
            expect(placeholderIcon('UNKNOWN')).toBe('restaurant_menu');
        });

        it('should return default icon for null', () => {
            expect(placeholderIcon(null)).toBe('restaurant_menu');
        });

        it('should return default icon for undefined', () => {
            expect(placeholderIcon()).toBe('restaurant_menu');
        });
    });

    describe('placeholderLabel', () => {
        it('should return meal type key for known slot', () => {
            expect(placeholderLabel('BREAKFAST')).toBe('MEAL_CARD.MEAL_TYPES.BREAKFAST');
        });

        it('should return OTHER key for null/undefined', () => {
            expect(placeholderLabel(null)).toBe('MEAL_CARD.MEAL_TYPES.OTHER');
            expect(placeholderLabel()).toBe('MEAL_CARD.MEAL_TYPES.OTHER');
        });
    });
}

function registerNutrientSignalTests(): void {
    describe('createNutrientBarsSignal', () => {
        it('should return empty array when snapshot is null', () => {
            const snapshot = signal<DashboardSnapshot | null>(null);
            const bars = createNutrientBarsSignal(snapshot);
            expect(bars()).toEqual([]);
        });

        it('should return 4 nutrient bars from snapshot', () => {
            const snapshot = signal<DashboardSnapshot | null>(
                buildSnapshot({
                    statistics: {
                        totalCalories: CALORIES,
                        averageProteins: PROTEIN,
                        averageFats: FATS,
                        averageCarbs: CARBS,
                        averageFiber: FIBER,
                        proteinGoal: PROTEIN_GOAL,
                        fatGoal: FAT_GOAL,
                        carbGoal: CARB_GOAL,
                        fiberGoal: FIBER_GOAL,
                    },
                }),
            );

            const bars = createNutrientBarsSignal(snapshot);
            const result = bars();

            expect(result).toHaveLength(BAR_COUNT);
            expect(result).toMatchObject([
                { id: 'protein', current: PROTEIN, target: PROTEIN_GOAL },
                { id: 'fats', current: FATS, target: FAT_GOAL },
                { id: 'carbs', current: CARBS, target: CARB_GOAL },
                { id: 'fiber', current: FIBER, target: FIBER_GOAL },
            ]);
        });
    });
}

function registerMealRingTests(): void {
    describe('createMealRingSignal', () => {
        it('should compute ring data from snapshot', () => {
            const snapshot = signal<DashboardSnapshot | null>(
                buildSnapshot({
                    dailyGoal: CALORIES,
                    weeklyCalorieGoal: WEEKLY_CALORIE_GOAL,
                    statistics: { totalCalories: DAILY_CONSUMED },
                }),
            );
            const weeklyConsumed = signal(WEEKLY_CONSUMED);
            const nutrientBars = signal([]);

            const ring = createMealRingSignal(snapshot, weeklyConsumed, nutrientBars);
            const result = ring();

            expect(result.dailyGoal).toBe(CALORIES);
            expect(result.dailyConsumed).toBe(DAILY_CONSUMED);
            expect(result.weeklyConsumed).toBe(WEEKLY_CONSUMED);
            expect(result.weeklyGoal).toBe(WEEKLY_CALORIE_GOAL);
        });

        it('should handle null snapshot', () => {
            const ring = createMealRingSignal(signal(null), signal(0), signal([]));
            expect(ring().dailyGoal).toBe(0);
            expect(ring().weeklyGoal).toBe(0);
        });
    });
}

function registerMealPreviewTests(): void {
    describe('createMealPreviewSignal', () => {
        it.each([
            ['BREAKFAST', ['early', 'late', 'LUNCH', 'DINNER']],
            ['LUNCH', ['early', 'late', 'BREAKFAST', 'DINNER']],
            ['DINNER', ['early', 'late', 'BREAKFAST', 'LUNCH']],
        ])('orders repeated %s meals chronologically and appends only missing slots', (mealType, expected) => {
            const laterMeal = createPreviewMeal('late', mealType, '2026-10-28T06:14:00+04:00');
            const earlierMeal = createPreviewMeal('early', mealType, '2026-10-28T05:53:00+04:00');
            const source = [laterMeal, earlierMeal];
            const meals = signal(source);
            const preview = createMealPreviewSignal(meals, signal(true));

            expect(preview().map(entry => entry.meal?.id ?? entry.slot)).toEqual(expected);
            expect(meals()).toEqual([laterMeal, earlierMeal]);
            expect(meals()).toBe(source);
        });

        it('compares meal instants across offsets and recomputes when another breakfast arrives', () => {
            const laterMeal = createPreviewMeal('late', 'BREAKFAST', '2026-10-28T06:14:00+04:00');
            const earlierMeal = createPreviewMeal('early', 'BREAKFAST', '2026-10-28T01:53:00Z');
            const meals = signal([laterMeal]);
            const preview = createMealPreviewSignal(meals, signal(true));

            expect(preview().map(entry => entry.meal?.id ?? entry.slot)).toEqual(['late', 'LUNCH', 'DINNER']);
            meals.set([laterMeal, earlierMeal]);
            expect(preview().map(entry => entry.meal?.id ?? entry.slot)).toEqual(['early', 'late', 'LUNCH', 'DINNER']);
        });

        it('interleaves snacks and unknown meals with main meals by time and normalizes their types', () => {
            const meals = signal([
                createPreviewMeal('snack', 'SNACK', '2026-10-28T10:00:00Z'),
                createPreviewMeal('late', 'breakfast', '2026-10-28T10:14:00Z'),
                createPreviewMeal('early', ' BREAKFAST ', '2026-10-28T01:53:00Z'),
                createPreviewMeal('other', null, '2026-10-28T12:00:00Z'),
                createPreviewMeal('unknown', 'BRUNCH', '2026-10-28T09:00:00Z'),
            ]);
            const preview = createMealPreviewSignal(meals, signal(true));

            expect(preview().map(entry => entry.meal?.id ?? entry.slot)).toEqual([
                'early',
                'unknown',
                'snack',
                'late',
                'other',
                'LUNCH',
                'DINNER',
            ]);
            expect(preview().map(entry => entry.slot)).toEqual([
                'BREAKFAST',
                undefined,
                'SNACK',
                'BREAKFAST',
                undefined,
                'LUNCH',
                'DINNER',
            ]);
        });

        it('uses the same tie-breaker as the day summary on every date and removes placeholders on other days', () => {
            const meals = signal([
                createPreviewMeal('c', 'DINNER', '2026-10-28T18:00:00Z'),
                createPreviewMeal('b', 'LUNCH', '2026-10-28T13:00:00Z'),
                createPreviewMeal('a', 'SNACK', '2026-10-28T13:00:00Z'),
            ]);
            const isTodaySelected = signal(true);
            const preview = createMealPreviewSignal(meals, isTodaySelected);

            expect(preview().map(entry => entry.meal?.id ?? entry.slot)).toEqual(['a', 'b', 'c', 'BREAKFAST']);
            isTodaySelected.set(false);
            expect(preview().map(entry => entry.meal?.id)).toEqual(['a', 'b', 'c']);
            expect(preview().map(entry => entry.labelKey)).toEqual(buildDaySummaryMeals(meals(), 'en', key => key).map(meal => meal.name));
        });

        it('shows all three empty slots only on an empty current day', () => {
            const isTodaySelected = signal(true);
            const preview = createMealPreviewSignal(signal([]), isTodaySelected);

            expect(preview()).toMatchObject([
                { slot: 'BREAKFAST', meal: null },
                { slot: 'LUNCH', meal: null },
                { slot: 'DINNER', meal: null },
            ]);
            isTodaySelected.set(false);
            expect(preview()).toEqual([]);
        });
    });
}

function createPreviewMeal(id: string, mealType: string | null, date: string): Meal {
    return {
        id: entityId<'meal'>(id),
        date: utcInstant(date),
        mealType,
        totalCalories: 100,
        totalProteins: 0,
        totalFats: 0,
        totalCarbs: 0,
        totalFiber: 0,
        totalAlcohol: 0,
        isNutritionAutoCalculated: true,
        items: [],
    };
}
