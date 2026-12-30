import type { WaistEntrySummaryPoint } from '../../../shared/models/waist-entry.data';
import type { WeightEntrySummaryPoint } from '../../../shared/models/weight-entry.data';

export type AggregatedStatistics = {
    dateFrom: Date;
    dateTo: Date;
    totalCalories: number;
    averageProteins: number;
    averageFats: number;
    averageCarbs: number;
    averageFiber: number;
    totalProteins: number;
    totalFats: number;
    totalCarbs: number;
    totalFiber: number;
    hasIncompleteCaloriesOrMacros?: boolean;
    breakfastCalories?: number;
    lunchCalories?: number;
    dinnerCalories?: number;
    snackCalories?: number;
    otherCalories?: number;
    mealCount?: number;
    trackedDayCount?: number;
};

export type GetStatisticsDto = {
    dateFrom: Date | string;
    dateTo: Date | string;
    quantizationDays?: number;
    timeZoneId?: string;
};

export type GetStatisticsSummaryDto = GetStatisticsDto & {
    bodyDateFrom?: string;
    bodyDateTo?: string;
    includeBodyMetrics?: boolean;
};

export type StatisticsSummary = {
    nutrition: AggregatedStatistics[];
    weight: WeightEntrySummaryPoint[];
    waist: WaistEntrySummaryPoint[];
    days?: StatisticsDay[];
};

export type StatisticsDay = {
    date: string;
    calorieGoal: number | null;
    proteinGoal: number | null;
    fatGoal: number | null;
    carbGoal: number | null;
    fiberGoal: number | null;
    waterGoalMl: number | null;
    waterMl: number | null;
    waterByTimeMl: readonly number[];
    meals: ReadonlyArray<{
        type: string;
        calories: number;
        proteins: number;
        fats: number;
        carbs: number;
        fiber: number;
        mealCount: number;
    }>;
};

export type MappedStatistics = {
    date: Date[];
    calories: Array<number | null>;
    nutrientsStatistic: NutrientsStatistics;
    aggregatedNutrients: AggregatedNutrients;
    mealStructure?: MealStructureTotals;
};

export type MealStructureTotals = {
    breakfastCalories: number;
    lunchCalories: number;
    dinnerCalories: number;
    snackCalories: number;
    otherCalories?: number;
    mealCount: number;
    trackedDayCount: number;
};

export type NutrientsStatistics = {
    proteins: number[];
    fats: number[];
    carbs: number[];
    fiber: number[];
};

export type AggregatedNutrients = {
    proteins: number;
    fats: number;
    carbs: number;
    fiber: number;
};
