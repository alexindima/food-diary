import type { CycleResponse } from './cycle.data';
import type { DailyAdvice } from './daily-advice.data';
import type { FastingSession } from './fasting.data';
import type { HydrationDaily, HydrationEntry } from './hydration.data';
import type { Meal } from './meal.data';
import type { CalendarDate, UtcInstant } from './semantics/date-value';
import type { TdeeInsight } from './tdee-insight.data';
import type { DashboardLayoutSettings } from './user.data';
import type { WaistEntrySummaryPoint } from './waist-entry.data';
import type { WeightEntrySummaryPoint } from './weight-entry.data';

export type DashboardSnapshot<TMeal = Meal> = {
    date: string;
    dateTo: string;
    dailyGoal: number;
    weeklyCalorieGoal: number;
    statistics: DashboardStatistics;
    weeklyCalories: WeeklyCaloriesPoint[];
    weight: DashboardWeight;
    waist: DashboardWaist;
    meals: DashboardMeals<TMeal>;
    hydration?: HydrationDaily | null;
    hydrationHistory?: DashboardHydrationHistory | null;
    advice?: DailyAdvice | null;
    recentCompletedFasts?: Array<{ startedAtUtc: UtcInstant; endedAtUtc: UtcInstant }> | null;
    comparison?: ClientPeriodComparison | null;
    currentFastingSession?: FastingSession | null;
    weightTrend?: WeightEntrySummaryPoint[];
    waistTrend?: WaistEntrySummaryPoint[];
    dashboardLayout?: DashboardLayoutSettings | null;
    caloriesBurned?: number;
    tdeeInsight?: TdeeInsight | null;
    currentCycle?: CycleResponse | null;
    cycleHidden?: boolean;
};

export type ClientPeriodMetric = { average: number; count: number };
export type ClientPeriodMetrics = Record<'weight' | 'waist' | 'hydration' | 'fasting', ClientPeriodMetric | null>;
export type ClientPeriodComparison = {
    previousFrom: CalendarDate;
    previousTo: CalendarDate;
    days: Array<{ calendarDate: CalendarDate; calories: number; hasMeals: boolean; hasIncompleteCaloriesOrMacros?: boolean }>;
    averageProteins: number | null;
    averageFats: number | null;
    averageCarbs: number | null;
    averageFiber: number | null;
    currentMetrics: ClientPeriodMetrics;
    previousMetrics: ClientPeriodMetrics;
};

export type DashboardHydrationHistory = {
    entries: HydrationEntry[];
    hasMore: boolean;
};

export type DashboardStatistics = {
    totalCalories: number;
    averageProteins: number;
    averageFats: number;
    averageCarbs: number;
    averageFiber: number;
    proteinGoal?: number | null;
    fatGoal?: number | null;
    carbGoal?: number | null;
    fiberGoal?: number | null;
};

export type WeeklyCaloriesPoint = {
    hasIncompleteCaloriesOrMacros?: boolean;
    hasMeals?: boolean;
    calendarDate?: string;
    date: string;
    calories: number;
    proteins?: number;
    fats?: number;
    carbs?: number;
    fiber?: number;
    calorieGoal?: number | null;
    proteinGoal?: number | null;
    fatGoal?: number | null;
    carbGoal?: number | null;
    fiberGoal?: number | null;
};

export type DashboardWeight = {
    latest: WeightEntrySummary | null;
    previous: WeightEntrySummary | null;
    desiredWeightKg: number | null;
};

export type DashboardWaist = {
    latest: WaistEntrySummary | null;
    previous: WaistEntrySummary | null;
    desiredWaistCm: number | null;
};

export type DashboardMeals<TMeal = Meal> = {
    revision?: string | null;
    items: TMeal[];
    total: number;
};

export type WeightEntrySummary = {
    date: string;
    weightKg: number;
};

export type WaistEntrySummary = {
    date: string;
    circumferenceCm: number;
};
