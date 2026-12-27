import { formatDateInputValue, normalizeEndOfLocalDay, normalizeStartOfLocalDay } from '../../../shared/lib/local-date.utils';
import { reportingPeriodStart } from '../../../shared/lib/reporting-period';
import { MS_PER_DAY } from '../../../shared/lib/time.constants';
import { profileDayFormatter } from '../../../shared/platform/profile-calendar-day';
import type { GetStatisticsSummaryDto } from '../models/statistics.data';
import { type DateRange, STATISTICS_METRICS, type StatisticsMetric } from '../models/statistics-report';

export type StatisticsRange = 'week' | 'month' | 'quarter' | 'halfYear' | 'year' | 'custom';
export type NutritionChartTab = StatisticsMetric | 'distribution';
export type { DateRange } from '../models/statistics-report';
export const MAX_PERIOD_OFFSET = 100;
export const MAX_STATISTICS_PERIOD_DAYS = 366;
export const normalizeStartOfDay = normalizeStartOfLocalDay;
export const normalizeEndOfDay = normalizeEndOfLocalDay;

export function isStatisticsRange(value: unknown): value is StatisticsRange {
    return value === 'week' || value === 'month' || value === 'quarter' || value === 'halfYear' || value === 'year' || value === 'custom';
}
export function isNutritionTab(value: unknown): value is NutritionChartTab {
    return value === 'distribution' || STATISTICS_METRICS.some(metric => metric === value);
}
export function getDateRangeDayCount(range: DateRange): number {
    const ordinal = (d: Date): number => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.max(1, 1 + (ordinal(range.end) - ordinal(range.start)) / MS_PER_DAY);
}
export function addCalendarDays(date: Date, count: number): Date {
    const result = new Date(date);
    result.setDate(result.getDate() + count);
    return result;
}
export function shiftPeriod(range: DateRange, offset: number): DateRange {
    const delta = offset * getDateRangeDayCount(range);
    return { start: addCalendarDays(range.start, delta), end: addCalendarDays(range.end, delta) };
}
export function getCurrentDateRange(
    range: StatisticsRange,
    customValue: { start: Date | null; end: Date | null } | null | undefined,
    now = new Date(),
): DateRange {
    const end = new Date(now);
    if (range !== 'custom') {
        return { start: reportingPeriodStart(range, end), end };
    }
    const startDate = customValue?.start;
    const endDate = customValue?.end;
    if (startDate === null || startDate === undefined || endDate === null || endDate === undefined) {
        return { start: new Date(end), end };
    }
    return startDate <= endDate ? { start: startDate, end: endDate } : { start: endDate, end: startDate };
}

// Search for the first instant of the profile's calendar date. Midnight may be
// skipped or repeated, and the two boundaries can have different UTC offsets.
export function profileDateBounds(range: DateRange, timeZoneId?: string): { start: Date; exclusiveEnd: Date } {
    const formatter = profileDayFormatter(timeZoneId);
    const next = addCalendarDays(range.end, 1);
    if (formatter === null) {
        return { start: normalizeStartOfDay(range.start), exclusiveEnd: normalizeStartOfDay(next) };
    }
    const midnight = (date: Date): Date => {
        const target = formatDateInputValue(date);
        const utc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
        let lo = utc - MS_PER_DAY;
        let hi = utc + MS_PER_DAY;
        while (hi - lo > 1) {
            const mid = Math.floor((lo + hi) / 2);
            const parts = formatter.formatToParts(mid);
            const key = ['year', 'month', 'day'].map(kind => parts.find(part => part.type === kind)?.value).join('-');
            if (key < target) {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        return new Date(hi);
    };
    return { start: midnight(range.start), exclusiveEnd: midnight(next) };
}
export function buildStatisticsSummaryRequest(range: DateRange, timeZoneId?: string): GetStatisticsSummaryDto {
    const bounds = profileDateBounds(range, timeZoneId);
    return {
        dateFrom: bounds.start,
        dateTo: new Date(bounds.exclusiveEnd.getTime() - 1),
        bodyDateFrom: formatDateInputValue(range.start),
        bodyDateTo: formatDateInputValue(range.end),
        quantizationDays: 1,
        ...(timeZoneId === undefined ? {} : { timeZoneId }),
    };
}
