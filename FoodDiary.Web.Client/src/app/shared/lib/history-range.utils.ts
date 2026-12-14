import { formatDateInputValue, normalizeEndOfUtcDay, normalizeStartOfUtcDay } from './local-date.utils';
import { reportingPeriodStart } from './reporting-period';
import { MS_PER_DAY } from './time.constants';

export type HistoryRange = 'week' | 'month' | 'quarter' | 'halfYear' | 'year' | 'custom';

export type HistoryDateRange = {
    start: Date;
    end: Date;
};

export type HistoryCustomRange = {
    start: Date | null;
    end: Date | null;
};

export type HistoryEntryFilters = {
    dateFrom: string;
    dateTo: string;
    sort: 'desc';
    limit: number;
};

export type HistorySummaryFilters = {
    dateFrom: string;
    dateTo: string;
    quantizationDays: number;
};

export type HistoryFilterConfig = {
    entriesLimitMax: number;
    entriesLimitPerDay: number;
    monthQuantizationDays: number;
    yearQuantizationDays: number;
    customQuantizationDivisor: number;
};

export function isHistoryRange(value: string): value is HistoryRange {
    return value === 'week' || value === 'month' || value === 'quarter' || value === 'halfYear' || value === 'year' || value === 'custom';
}

export function calculateHistoryRangeDates(
    range: HistoryRange,
    customRange: HistoryCustomRange | null | undefined,
    now = new Date(),
): HistoryDateRange {
    return range === 'custom' ? buildCustomRange(customRange, now) : { start: reportingPeriodStart(range, now), end: new Date(now) };
}

export function buildDefaultHistoryCustomRange(now = new Date()): HistoryDateRange {
    return calculateHistoryRangeDates('month', null, now);
}

export function buildHistoryFiltersForRange(
    range: HistoryRange,
    customRange: HistoryCustomRange | null | undefined,
    config: HistoryFilterConfig,
    now = new Date(),
): {
    entriesParams: HistoryEntryFilters;
    summaryParams: HistorySummaryFilters;
    rangeKey: string;
} {
    const { start, end } = calculateHistoryRangeDates(range, customRange, now);
    const normalizedStart = normalizeStartOfHistoryDay(start);
    const normalizedEnd = normalizeEndOfHistoryDay(end);
    const dateFrom = normalizedStart.toISOString();
    const dateTo = normalizedEnd.toISOString();
    const totalDays = Math.max(1, Math.ceil((normalizedEnd.getTime() - normalizedStart.getTime()) / MS_PER_DAY));
    const quantizationDays = getHistoryQuantizationDays(range, totalDays, config);

    return {
        entriesParams: {
            dateFrom,
            dateTo,
            sort: 'desc',
            limit: Math.min(config.entriesLimitMax, totalDays * config.entriesLimitPerDay),
        },
        summaryParams: {
            dateFrom,
            dateTo,
            quantizationDays,
        },
        rangeKey: `${dateFrom}_${dateTo}_${quantizationDays}`,
    };
}

export function normalizeStartOfHistoryDay(date: Date): Date {
    return normalizeStartOfUtcDay(date);
}

export function normalizeEndOfHistoryDay(date: Date): Date {
    return normalizeEndOfUtcDay(date);
}

export function formatHistoryDateInput(date: Date): string {
    return formatDateInputValue(date);
}

function buildCustomRange(customRange: HistoryCustomRange | null | undefined, now: Date): HistoryDateRange {
    const fallback = buildDefaultHistoryCustomRange(now);

    return {
        start: customRange?.start !== null && customRange?.start !== undefined ? new Date(customRange.start) : fallback.start,
        end: customRange?.end !== null && customRange?.end !== undefined ? new Date(customRange.end) : fallback.end,
    };
}

function getHistoryQuantizationDays(range: HistoryRange, totalDays: number, config: HistoryFilterConfig): number {
    switch (range) {
        case 'week': {
            return 1;
        }
        case 'month':
        case 'quarter':
        case 'halfYear': {
            return config.monthQuantizationDays;
        }
        case 'year': {
            return config.yearQuantizationDays;
        }
        case 'custom': {
            return Math.max(1, Math.round(totalDays / config.customQuantizationDivisor));
        }
    }
}
