import { computed, type Signal } from '@angular/core';

import type { DaySummaryMeal } from '../../../components/shared/day-nutrition-summary/day-summary.types';
import type { NutrientBar } from '../../../components/shared/nutrition-summary/nutrition-summary.types';
import { formatTimeInputValue } from '../../../shared/lib/local-date.utils';
import { type MealTypeOption, normalizeMealType } from '../../../shared/lib/meal-type.util';
import type { DashboardSnapshot } from '../../../shared/models/dashboard.data';
import type { Meal } from '../../../shared/models/meal.data';
import { buildDaySummaryProducts } from './nutrition-details.mapper';

export type DashboardMealPreviewEntry = {
    meal: Meal | null;
    slot?: MealTypeOption;
    icon: string;
    labelKey: string;
};

const MEAL_SLOTS: readonly MealTypeOption[] = ['BREAKFAST', 'LUNCH', 'DINNER'];
const SUMMARY_ICONS: Record<MealTypeOption, DaySummaryMeal['icon']> = {
    BREAKFAST: 'sun',
    LUNCH: 'dish',
    DINNER: 'moon',
    SNACK: 'apple',
    OTHER: 'dish',
};

function compareMealTime(a: Meal, b: Meal): number {
    const elapsed = Date.parse(a.date) - Date.parse(b.date);
    return elapsed === 0 ? a.id.localeCompare(b.id) : elapsed;
}

export function buildDaySummaryMeals(meals: readonly Meal[], language: string, translate: (key: string) => string): DaySummaryMeal[] {
    const locale = language.replace(/[_-].*$/s, '');
    return [...meals].sort(compareMealTime).map(meal => {
        const slot = normalizeMealType(meal.mealType) ?? 'OTHER';
        return {
            name: translate(placeholderLabel(slot)),
            time: formatTimeInputValue(new Date(meal.date)),
            icon: SUMMARY_ICONS[slot],
            calories: meal.totalCalories,
            protein: meal.totalProteins,
            fats: meal.totalFats,
            carbs: meal.totalCarbs,
            fiber: meal.totalFiber,
            products: buildDaySummaryProducts(meal, locale),
        };
    });
}

export function placeholderIcon(slot?: string | null): string {
    switch (slot) {
        case 'BREAKFAST': {
            return 'wb_sunny';
        }
        case 'LUNCH': {
            return 'lunch_dining';
        }
        case 'DINNER': {
            return 'nights_stay';
        }
        case 'SNACK': {
            return 'cookie';
        }
        case 'OTHER': {
            return 'more_horiz';
        }
        case null:
        case undefined: {
            return 'restaurant_menu';
        }
        default: {
            return 'restaurant_menu';
        }
    }
}

export function placeholderLabel(slot?: string | null): string {
    if (slot === null || slot === undefined || slot.length === 0) {
        return 'MEAL_CARD.MEAL_TYPES.OTHER';
    }
    return `MEAL_CARD.MEAL_TYPES.${slot}`;
}

export function createNutrientBarsSignal(snapshot: Signal<DashboardSnapshot | null>): Signal<NutrientBar[]> {
    return computed<NutrientBar[]>(() => {
        const s = snapshot();
        if (s === null) {
            return [];
        }

        return [
            {
                id: 'protein',
                label: 'Protein',
                labelKey: 'GENERAL.NUTRIENTS.PROTEIN',
                current: s.statistics.averageProteins,
                target: s.statistics.proteinGoal ?? 0,
                unit: 'g',
                unitKey: 'GENERAL.UNITS.G',
                colorStart: 'var(--fd-color-nutrition-proteins)',
                colorEnd: 'var(--fd-color-nutrition-proteins)',
            },
            {
                id: 'fats',
                label: 'Fats',
                labelKey: 'GENERAL.NUTRIENTS.FAT',
                current: s.statistics.averageFats,
                target: s.statistics.fatGoal ?? 0,
                unit: 'g',
                unitKey: 'GENERAL.UNITS.G',
                colorStart: 'var(--fd-color-amber-500)',
                colorEnd: 'var(--fd-color-orange-500)',
            },
            {
                id: 'carbs',
                label: 'Carbs',
                labelKey: 'GENERAL.NUTRIENTS.CARB',
                current: s.statistics.averageCarbs,
                target: s.statistics.carbGoal ?? 0,
                unit: 'g',
                unitKey: 'GENERAL.UNITS.G',
                colorStart: 'var(--fd-color-nutrition-carbs)',
                colorEnd: 'var(--fd-color-nutrition-carbs)',
            },
            {
                id: 'fiber',
                label: 'Fiber',
                labelKey: 'SHARED.NUTRIENTS_SUMMARY.FIBER',
                current: s.statistics.averageFiber,
                target: s.statistics.fiberGoal ?? 0,
                unit: 'g',
                unitKey: 'GENERAL.UNITS.G',
                colorStart: 'var(--fd-color-rose-500)',
                colorEnd: 'var(--fd-color-rose-500)',
            },
        ];
    });
}

export function createMealRingSignal(
    snapshot: Signal<DashboardSnapshot | null>,
    weeklyConsumed: Signal<number>,
    nutrientBars: Signal<NutrientBar[]>,
): Signal<{
    dailyGoal: number;
    dailyConsumed: number;
    weeklyConsumed: number;
    weeklyGoal: number;
    nutrientBars: NutrientBar[];
}> {
    return computed(() => {
        const s = snapshot();
        const dailyGoal = s?.dailyGoal ?? 0;
        const consumedToday = s?.statistics.totalCalories ?? 0;

        return {
            dailyGoal,
            dailyConsumed: consumedToday,
            weeklyConsumed: weeklyConsumed(),
            weeklyGoal: s === null ? 0 : s.weeklyCalorieGoal,
            nutrientBars: nutrientBars(),
        };
    });
}

function mealPreviewEntry(meal: Meal | null, slot?: MealTypeOption): DashboardMealPreviewEntry {
    return { meal, slot, icon: placeholderIcon(slot), labelKey: placeholderLabel(slot) };
}

export function createMealPreviewSignal(meals: Signal<Meal[]>, isTodaySelected: Signal<boolean>): Signal<DashboardMealPreviewEntry[]> {
    return computed(() => {
        const entries = [...meals()]
            .sort(compareMealTime)
            .map(meal => mealPreviewEntry(meal, normalizeMealType(meal.mealType) ?? undefined));

        if (isTodaySelected()) {
            for (const slot of MEAL_SLOTS) {
                if (!entries.some(entry => entry.slot === slot)) {
                    entries.push(mealPreviewEntry(null, slot));
                }
            }
        }
        return entries;
    });
}
