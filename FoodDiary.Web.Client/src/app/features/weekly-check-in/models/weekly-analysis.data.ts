import type { CalendarDate, UtcInstant } from '../../../shared/models/semantics/date-value';
import type { EntityId } from '../../../shared/models/semantics/entity-id';

export type WeeklyAnalysisId = EntityId<'weekly-analysis'>;
export const ANALYSIS_STATUSES = ['ready', 'pending', 'processing', 'insufficient', 'input_changed', 'unavailable'] as const;
export const ANALYSIS_AVAILABILITY = ['available', 'disabled', 'consent_required', 'premium_required', 'trial'] as const;
export const ANALYSIS_METRICS = ['kcal', 'protein_g', 'fat_g', 'carbs_g', 'fiber_g'] as const;
export const ANALYSIS_NUTRIENTS = [
    'vitamin_c_mg',
    'calcium_mg',
    'iron_mg',
    'sodium_mg',
    'potassium_mg',
    'magnesium_mg',
    'vitamin_b12_ug',
] as const;
export type AnalysisPeriod = {
    id: WeeklyAnalysisId;
    trial: boolean;
    status: (typeof ANALYSIS_STATUSES)[number];
    localStart: CalendarDate;
    localEnd: CalendarDate;
    startUtc: UtcInstant;
    endUtc: UtcInstant;
    timeZoneId: string;
    viewed: boolean;
    loggedDays?: number | null;
    comparableDays?: number | null;
    failureReason?: string | null;
};
export type AnalysisHistory = {
    availability: (typeof ANALYSIS_AVAILABILITY)[number];
    selected: AnalysisPeriod | null;
    trial: AnalysisPeriod | null;
    expectingReport?: boolean;
    trialLoggedDays: number | null;
    weeks: AnalysisPeriod[];
    nextBefore: CalendarDate | null;
};
export type AnalysisAdvice = {
    title: string;
    description?: string | null;
    suggestedFoods?: string[] | null;
    targetDays?: number | null;
};
export type AnalysisNutrient = {
    metric: (typeof ANALYSIS_NUTRIENTS)[number];
    average: number;
    reference: number;
    days: number;
};
export type AnalysisQuality = {
    ideas: AnalysisAdvice[];
    nutrients: AnalysisNutrient[];
};
export type BodyTrendMetric = {
    latestValue: number;
    latestDate: CalendarDate;
    samples: number;
    firstWeekStart: CalendarDate;
    lastWeekStart: CalendarDate;
    firstWeekAverage: number;
    lastWeekAverage: number;
    firstWeekSamples: number;
    lastWeekSamples: number;
    change: number | null;
    target: number | null;
};
export type AnalysisBodyTrend = {
    localStart: CalendarDate;
    localEnd: CalendarDate;
    weight: BodyTrendMetric | null;
    waist: BodyTrendMetric | null;
};
export type AnalysisReport = {
    quality?: AnalysisQuality | null;
    bodyTrend?: AnalysisBodyTrend | null;
    period: AnalysisPeriod;
    loggedDays: number;
    comparableDays: number;
    limited: boolean;
    diaryChanged: boolean;
    summary: string | null;
    strengths: AnalysisAdvice[];
    observations: AnalysisAdvice[];
    recommendations: AnalysisAdvice[];
    focus: AnalysisAdvice | null;
    comparisons: Array<{ metric: (typeof ANALYSIS_METRICS)[number]; recorded: number; goal: number; days: number }>;
};
