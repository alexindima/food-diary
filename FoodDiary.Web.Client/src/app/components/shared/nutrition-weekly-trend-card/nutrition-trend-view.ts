import { formatDate } from '@angular/common';
import type { FdUiLineChartPoint } from 'fd-ui-kit';

import type { WeeklyCaloriesPoint } from '../../../shared/models/dashboard.data';

export const NUTRIENTS = ['proteins', 'fats', 'carbs', 'fiber'] as const;
export type TrendNutrient = (typeof NUTRIENTS)[number];
export type NutritionInsightMetric = 'calories' | TrendNutrient;
export type NutritionTrendGoals = Partial<Record<TrendNutrient, number | null>>;
export type NutritionTrendPoint = WeeklyCaloriesPoint & { hasEntries?: boolean };
type DailyGoals = Record<NutritionInsightMetric, number | null>;

export type TrendPoint = Record<NutritionInsightMetric, number> & {
    dateKey: string;
    label: string;
    fullDateLabel: string;
    dayLabel: string;
    weekday: string;
    monthLabel: string;
    hasEntries: boolean;
    goals: DailyGoals;
    contributions: Array<{ key: TrendNutrient; calories: number }>;
};

export type TrendDay = Pick<TrendPoint, 'dateKey' | 'fullDateLabel' | 'hasEntries'> & {
    calorieLabel: string;
    goalPercent: number | null;
    above: boolean;
    difference: string;
    balanceKey: string;
    metrics: Array<{
        key: TrendNutrient;
        label: string;
        color: string;
        value: string | null;
        percent: number | null;
        series: FdUiLineChartPoint[];
    }>;
};

export const METRIC_LABEL_KEYS: Record<NutritionInsightMetric, string> = {
    calories: 'GENERAL.NUTRIENTS.CALORIES',
    proteins: 'GENERAL.NUTRIENTS.PROTEIN',
    fats: 'GENERAL.NUTRIENTS.FAT',
    carbs: 'GENERAL.NUTRIENTS.CARB',
    fiber: 'SHARED.NUTRIENTS_SUMMARY.FIBER',
};

const CALORIES_PER_GRAM: Record<TrendNutrient, number> = { proteins: 4, fats: 9, carbs: 4, fiber: 2 };
const PERCENT_SCALE = 100;

export function nutrientColor(key: TrendNutrient): string {
    return `var(--fd-color-nutrition-plot-${key})`;
}

// Older snapshots omit targets. An explicit null means the day had no goal.
function dailyTarget(value: number | null | undefined, fallback: number | null | undefined): number | null {
    const target = value === undefined ? fallback : value;
    return target !== null && target !== undefined && Number.isFinite(target) && target > 0 ? target : null;
}

export function trendPoint(point: NutritionTrendPoint, locale: string, fallback: NutritionTrendGoals & { calories: number }): TrendPoint {
    const fullDate = formatDate(point.date, 'EEE, d MMMM', locale);
    const values = {
        calories: point.calories,
        proteins: point.proteins ?? 0,
        fats: point.fats ?? 0,
        carbs: point.carbs ?? 0,
        fiber: point.fiber ?? 0,
    };
    return {
        ...values,
        goals: {
            // Only an explicit daily target can be zero. A zero fallback means no goal.
            calories: point.calorieGoal === 0 ? 0 : dailyTarget(point.calorieGoal, fallback.calories),
            proteins: dailyTarget(point.proteinGoal, fallback.proteins),
            fats: dailyTarget(point.fatGoal, fallback.fats),
            carbs: dailyTarget(point.carbGoal, fallback.carbs),
            fiber: dailyTarget(point.fiberGoal, fallback.fiber),
        },
        dateKey: formatDate(point.date, 'yyyy-MM-dd', 'en-US'),
        label: formatDate(point.date, 'd MMM', locale),
        fullDateLabel: fullDate.charAt(0).toLocaleUpperCase(locale) + fullDate.slice(1),
        dayLabel: formatDate(point.date, 'd', locale),
        weekday: formatDate(point.date, 'EEE', locale),
        monthLabel: formatDate(point.date, 'MMM', locale),
        hasEntries: point.hasEntries ?? Object.values(values).some(value => value > 0),
        contributions: NUTRIENTS.map(key => ({ key, calories: values[key] * CALORIES_PER_GRAM[key] })),
    };
}

export function stackCalories(point: TrendPoint): number {
    return point.contributions.reduce((total, item) => total + item.calories, 0);
}

function goalPercent(value: number, goal: number | null | undefined): number | null {
    return goal !== null && goal !== undefined && goal > 0 ? Math.round((value / goal) * PERCENT_SCALE) : null;
}

function miniature(points: readonly TrendPoint[], current: TrendPoint, key: TrendNutrient): FdUiLineChartPoint[] {
    return points.map((point, index) => ({
        label: point.fullDateLabel,
        value: point.hasEntries ? point[key] : null,
        showMarker: point === current || (points[index - 1]?.hasEntries !== true && points[index + 1]?.hasEntries !== true),
    }));
}

export function trendDay(point: TrendPoint, points: readonly TrendPoint[], formatter: Intl.NumberFormat): TrendDay {
    const dailyGoal = point.goals.calories;
    const difference = dailyGoal === null ? 0 : Math.round(point.calories - dailyGoal);
    return {
        dateKey: point.dateKey,
        fullDateLabel: point.fullDateLabel,
        hasEntries: point.hasEntries,
        calorieLabel: formatter.format(point.calories),
        goalPercent: goalPercent(point.calories, dailyGoal),
        above: difference > 0,
        difference: formatter.format(Math.abs(difference)),
        balanceKey: difference === 0 ? 'NUTRITION_TREND.ON_TARGET' : difference > 0 ? 'NUTRITION_TREND.OVER' : 'NUTRITION_TREND.LEFT',
        metrics: NUTRIENTS.map(key => ({
            key,
            label: METRIC_LABEL_KEYS[key],
            color: nutrientColor(key),
            value: point.hasEntries ? formatter.format(point[key]) : null,
            percent: point.hasEntries ? goalPercent(point[key], point.goals[key]) : null,
            series: miniature(points, point, key),
        })),
    };
}
