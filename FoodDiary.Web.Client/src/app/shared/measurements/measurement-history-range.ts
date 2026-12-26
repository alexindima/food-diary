import {
    calculateHistoryRangeDates,
    type HistoryCustomRange,
    type HistoryDateRange,
    type HistoryRange,
    type HistorySummaryFilters,
    normalizeEndOfHistoryDay,
    normalizeStartOfHistoryDay,
} from '../lib/history-range.utils';

export function calculateMeasurementHistoryRangeDates(
    range: HistoryRange,
    customRange: HistoryCustomRange | null | undefined,
    now = new Date(),
): HistoryDateRange {
    // Month arrows and the monthly view describe the same calendar page.
    if (range === 'month') {
        return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: new Date(now) };
    }
    return calculateHistoryRangeDates(range, customRange, now);
}

export function buildMeasurementHistoryFiltersForRange(
    range: HistoryRange,
    customRange: HistoryCustomRange | null | undefined,
    now = new Date(),
): {
    summaryParams: HistorySummaryFilters;
    rangeKey: string;
} {
    const { start, end } = calculateMeasurementHistoryRangeDates(range, customRange, now);
    const dateFrom = normalizeStartOfHistoryDay(start).toISOString();
    const dateTo = normalizeEndOfHistoryDay(end).toISOString();
    // A measurement is unique per calendar date. Wider buckets lose both endpoint values and dates.
    return { summaryParams: { dateFrom, dateTo, quantizationDays: 1 }, rangeKey: `${dateFrom}_${dateTo}` };
}
