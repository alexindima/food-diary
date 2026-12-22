import type { NutrientBar } from '../nutrition-summary/nutrition-summary.types';

export type DaySummaryValues = {
    calories: number;
    protein: number;
    fats: number;
    carbs: number;
    fiber: number;
};

export type DaySummaryProduct = DaySummaryValues & { name: string };

export type DaySummaryMeal = DaySummaryValues & {
    name: string;
    time: string;
    icon: 'sun' | 'dish' | 'apple' | 'moon';
    products: readonly DaySummaryProduct[];
};

export type DayNutritionSummaryData = {
    dailyGoal: number;
    dailyConsumed: number;
    weeklyConsumed: number;
    weeklyGoal: number | null;
    nutrientBars: NutrientBar[] | null;
    mealCount?: number;
    meals: readonly DaySummaryMeal[];
    dayKey: string;
};
