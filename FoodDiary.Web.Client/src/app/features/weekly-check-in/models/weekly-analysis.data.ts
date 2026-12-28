import type { CalendarDate, UtcInstant } from '../../../shared/models/semantics/date-value';
import type { EntityId } from '../../../shared/models/semantics/entity-id';

export type WeeklyAnalysisId = EntityId<'weekly-analysis'>;
export const ANALYSIS_STATUSES = ['ready', 'pending', 'processing', 'insufficient', 'input_changed', 'unavailable'] as const;
export const ANALYSIS_AVAILABILITY = ['available', 'disabled', 'consent_required', 'premium_required', 'trial'] as const;
export const ANALYSIS_METRICS = ['kcal', 'protein_g', 'fat_g', 'carbs_g', 'fiber_g'] as const;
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
};
export type AnalysisHistory = {
    availability: (typeof ANALYSIS_AVAILABILITY)[number];
    selected: AnalysisPeriod | null;
    trial: AnalysisPeriod | null;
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
export type AnalysisReport = {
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
