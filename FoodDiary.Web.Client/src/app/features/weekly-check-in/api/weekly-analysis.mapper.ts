import type { WeeklyAnalysisAdviceHttpResponse } from '../../../shared/api/sdk/generated/model/weekly-analysis-advice-http-response';
import type { WeeklyAnalysisHistoryHttpResponse } from '../../../shared/api/sdk/generated/model/weekly-analysis-history-http-response';
import type { WeeklyAnalysisReportHttpResponse } from '../../../shared/api/sdk/generated/model/weekly-analysis-report-http-response';
import type { WeeklyAnalysisSummaryHttpResponse } from '../../../shared/api/sdk/generated/model/weekly-analysis-summary-http-response';
import { requireSdkFields, sdkEnum } from '../../../shared/api/sdk/sdk-response';
import { calendarDate, optionalCalendarDate, utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import {
    ANALYSIS_AVAILABILITY,
    ANALYSIS_METRICS,
    ANALYSIS_STATUSES,
    type AnalysisAdvice,
    type AnalysisHistory,
    type AnalysisPeriod,
    type AnalysisReport,
} from '../models/weekly-analysis.data';

function period(response: WeeklyAnalysisSummaryHttpResponse): AnalysisPeriod {
    const value = requireSdkFields(response, [
        'id',
        'trial',
        'status',
        'localStart',
        'localEnd',
        'startUtc',
        'endUtc',
        'timeZoneId',
        'viewed',
    ]);
    return {
        ...value,
        id: entityId<'weekly-analysis'>(value.id),
        status: sdkEnum(value.status, ANALYSIS_STATUSES),
        localStart: calendarDate(value.localStart),
        localEnd: calendarDate(value.localEnd),
        startUtc: utcInstant(value.startUtc),
        endUtc: utcInstant(value.endUtc),
    };
}

export function analysisHistoryFromSdk(response: WeeklyAnalysisHistoryHttpResponse): AnalysisHistory {
    const value = requireSdkFields(response, ['weeks']);
    return {
        availability: sdkEnum(value.availability ?? 'available', ANALYSIS_AVAILABILITY),
        weeks: value.weeks.map(period),
        selected: value.selected !== null && value.selected !== undefined ? period(value.selected) : null,
        trial: value.trial !== null && value.trial !== undefined ? period(value.trial) : null,
        trialLoggedDays: value.trialLoggedDays ?? null,
        nextBefore: optionalCalendarDate(value.nextBefore ?? null),
    };
}

function advice(value: WeeklyAnalysisAdviceHttpResponse): AnalysisAdvice {
    return requireSdkFields(value, ['title']);
}

export function analysisReportFromSdk(response: WeeklyAnalysisReportHttpResponse): AnalysisReport {
    const value = requireSdkFields(response, [
        'period',
        'loggedDays',
        'comparableDays',
        'limited',
        'diaryChanged',
        'strengths',
        'observations',
        'recommendations',
        'comparisons',
    ]);
    return {
        ...value,
        period: period(value.period),
        summary: value.summary ?? null,
        strengths: value.strengths.map(advice),
        observations: value.observations.map(advice),
        recommendations: value.recommendations.map(advice),
        focus: value.focus !== null && value.focus !== undefined ? advice(value.focus) : null,
        comparisons: value.comparisons.map(row => {
            const comparison = requireSdkFields(row, ['metric', 'goal', 'recorded', 'days']);
            return { ...comparison, metric: sdkEnum(comparison.metric, ANALYSIS_METRICS) };
        }),
    };
}
