import type { CalendarDate } from './semantics/date-value';

export type TdeeTracking = {
    endDate: CalendarDate;
    nutritionDays: readonly boolean[];
    weightCounts: readonly number[];
    requiredNutritionDays: number;
    requiredWeightEntries: number;
    requiredWeightSpanDays: number;
};

export type TdeeInsight = {
    tracking?: TdeeTracking | null;
    estimatedTdee: number | null;
    adaptiveTdee: number | null;
    bmr: number | null;
    suggestedCalorieTarget: number | null;
    goalsRevision?: string;
    currentCalorieTarget: number | null;
    weightTrendPerWeek: number | null;
    confidence: 'none' | 'low' | 'medium' | 'high';
    dataDaysUsed: number;
    goalAdjustmentHint: string | null;
};
