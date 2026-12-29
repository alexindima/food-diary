import type { WeeklyAnalysisAdviceHttpResponse } from '../../../shared/api/sdk/generated/model/weekly-analysis-advice-http-response';
import type { WeeklyAnalysisBodyMetricHttpResponse } from '../../../shared/api/sdk/generated/model/weekly-analysis-body-metric-http-response';
import type { WeeklyAnalysisHistoryHttpResponse } from '../../../shared/api/sdk/generated/model/weekly-analysis-history-http-response';
import type { WeeklyAnalysisReportHttpResponse } from '../../../shared/api/sdk/generated/model/weekly-analysis-report-http-response';
import type { WeeklyAnalysisSummaryHttpResponse } from '../../../shared/api/sdk/generated/model/weekly-analysis-summary-http-response';
import { requireSdkFields, sdkEnum } from '../../../shared/api/sdk/sdk-response';
import { calendarDate, optionalCalendarDate, utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import {
    ANALYSIS_AVAILABILITY,
    ANALYSIS_METRICS,
    ANALYSIS_NUTRIENTS,
    ANALYSIS_STATUSES,
    type AnalysisAdvice,
    type AnalysisBodyTrend,
    type AnalysisHistory,
    type AnalysisPeriod,
    type AnalysisQuality,
    type AnalysisReport,
    type BodyTrendMetric,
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
        expectingReport: value.expectingReport === true,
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

function quality(source: WeeklyAnalysisReportHttpResponse['quality']): AnalysisQuality | null {
    if (source === null || source === undefined) {
        return null;
    }
    const review = requireSdkFields(source, ['ideas', 'nutrients']);
    return {
        ideas: review.ideas.map(advice),
        nutrients: review.nutrients.map(item => {
            const nutrient = requireSdkFields(item, ['metric', 'average', 'reference', 'days']);
            return { ...nutrient, metric: sdkEnum(nutrient.metric, ANALYSIS_NUTRIENTS) };
        }),
    };
}

function measurement(source: WeeklyAnalysisBodyMetricHttpResponse | null | undefined): BodyTrendMetric | null {
    if (source === null || source === undefined) {
        return null;
    }
    const metric = requireSdkFields(source, [
        'latestDate',
        'latestValue',
        'samples',
        'firstWeekStart',
        'lastWeekStart',
        'firstWeekAverage',
        'lastWeekAverage',
        'firstWeekSamples',
        'lastWeekSamples',
    ]);
    return {
        ...metric,
        latestDate: calendarDate(metric.latestDate),
        firstWeekStart: calendarDate(metric.firstWeekStart),
        lastWeekStart: calendarDate(metric.lastWeekStart),
        change: metric.change ?? null,
        target: metric.target ?? null,
    };
}

function bodyTrend(source: WeeklyAnalysisReportHttpResponse['bodyTrend']): AnalysisBodyTrend | null {
    if (source === null || source === undefined) {
        return null;
    }
    const trend = requireSdkFields(source, ['localStart', 'localEnd']);
    const weight = measurement(trend.weight);
    const waist = measurement(trend.waist);
    return weight !== null || waist !== null
        ? {
              localStart: calendarDate(trend.localStart),
              localEnd: calendarDate(trend.localEnd),
              weight,
              waist,
          }
        : null;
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
        bodyTrend: bodyTrend(value.bodyTrend),
        quality: quality(value.quality),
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
