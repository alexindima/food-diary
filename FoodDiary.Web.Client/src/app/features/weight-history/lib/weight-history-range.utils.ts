import {
    buildDefaultHistoryCustomRange,
    calculateHistoryRangeDates as calculateSharedHistoryRangeDates,
    formatHistoryDateInput,
    isHistoryRange,
    normalizeEndOfHistoryDay,
    normalizeStartOfHistoryDay,
} from '../../../shared/lib/history-range.utils';
import type { WeightEntrySummaryFilters } from '../../../shared/models/weight-entry.data';
import type { WeightHistoryCustomRange, WeightHistoryDateRange, WeightHistoryRange } from './weight-history.types';

export function isWeightHistoryRange(value: string): value is WeightHistoryRange {
    return isHistoryRange(value);
}

export function calculateWeightHistoryRangeDates(
    range: WeightHistoryRange,
    customRange: WeightHistoryCustomRange | null | undefined,
    now = new Date(),
): WeightHistoryDateRange {
    // Month arrows and the monthly view describe the same calendar page.
    if (range === 'month') {
        return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: new Date(now) };
    }
    return calculateSharedHistoryRangeDates(range, customRange, now);
}

export function buildDefaultWeightHistoryCustomRange(now = new Date()): WeightHistoryDateRange {
    return buildDefaultHistoryCustomRange(now);
}

export function buildWeightHistoryFiltersForRange(
    range: WeightHistoryRange,
    customRange: WeightHistoryCustomRange | null | undefined,
    now = new Date(),
): {
    summaryParams: WeightEntrySummaryFilters;
    rangeKey: string;
} {
    const { start, end } = calculateWeightHistoryRangeDates(range, customRange, now);
    const dateFrom = normalizeStartOfDay(start).toISOString();
    const dateTo = normalizeEndOfDay(end).toISOString();
    // A measurement is unique per calendar date. Wider buckets lose both endpoint values and dates.
    return { summaryParams: { dateFrom, dateTo, quantizationDays: 1 }, rangeKey: `${dateFrom}_${dateTo}` };
}

export function normalizeStartOfDay(date: Date): Date {
    return normalizeStartOfHistoryDay(date);
}

export function normalizeEndOfDay(date: Date): Date {
    return normalizeEndOfHistoryDay(date);
}

export function formatWeightHistoryDateInput(date: Date): string {
    return formatHistoryDateInput(date);
}
