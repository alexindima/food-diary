import { formatHistoryNumericDate } from '../../../shared/lib/history-date-labels';
import { parseCalendarDateUtc } from '../../../shared/lib/local-date.utils';
import { resolveAppLocale } from '../../../shared/lib/locale.constants';
import { type CalendarDate, calendarDate } from '../../../shared/models/semantics/date-value';
import type { WeightEntry, WeightEntrySummaryFilters, WeightEntrySummaryPoint } from '../../../shared/models/weight-entry.data';
import type { WeightEntryViewModel } from './weight-history.types';

export { formatHistoryNumericDate as formatWeightHistoryNumericDate } from '../../../shared/lib/history-date-labels';

const CALENDAR_DATE_LENGTH = 10;
const DAY_MS = 86_400_000;
const PERCENT = 100;
const GRID_INTERVALS = 4;
const MIN_STEP = 0.05;
const DENSE_COUNT = 14;
const BASE = 10;
// eslint-disable-next-line @typescript-eslint/no-magic-numbers -- Preferred tick spacings within each decimal decade.
const STEP_FACTORS = [1, 2, 2.5, 5, 10] as const;

export type WeightHistoryChartPoint = {
    date: CalendarDate;
    timestamp: number;
    label: string;
    value: number;
};

type Position = { x: number; y: number };

export type WeightHistoryTrend = {
    points: Array<WeightHistoryChartPoint & Position>;
    line: string;
    area: string;
    delta: number | null;
    icon: string;
    minimum: number;
    maximum: number;
    average: number;
    dense: boolean;
    ticks: Array<{ x: number; label: string; minor: boolean }>;
    grid: Array<{ y: number; value: number }>;
    goalY: number | null;
};

// With daily granularity the API returns one measurement or an empty day.
// A multi-day average is not a measurement and must never be plotted as one.
export function buildWeightHistoryChartPoints(points: readonly WeightEntrySummaryPoint[], locale: string): WeightHistoryChartPoint[] {
    const format = new Intl.DateTimeFormat(resolveAppLocale(locale), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const result: WeightHistoryChartPoint[] = [];
    for (const { startDate, endDate, averageWeightKg } of points) {
        const date = calendarDate(startDate.slice(0, CALENDAR_DATE_LENGTH));
        const day = parseCalendarDateUtc(startDate);
        if (day === null || endDate.slice(0, CALENDAR_DATE_LENGTH) !== date || !Number.isFinite(averageWeightKg) || averageWeightKg <= 0) {
            continue;
        }
        result.push({ date, timestamp: day.getTime(), label: format.format(day), value: averageWeightKg });
    }
    return result.sort((a, b) => a.timestamp - b.timestamp);
}

export type WeightHistoryChartPeriod = { start: number; end: number };

export function buildWeightHistoryChartPeriod(
    filters: Pick<WeightEntrySummaryFilters, 'dateFrom' | 'dateTo'> | null,
): WeightHistoryChartPeriod | null {
    const start = parseCalendarDateUtc(filters?.dateFrom);
    const end = parseCalendarDateUtc(filters?.dateTo);
    return start === null || end === null || end < start ? null : { start: start.getTime(), end: end.getTime() };
}

export function formatWeightHistoryPeriod(period: WeightHistoryChartPeriod | null, locale: string): string {
    if (period === null) {
        return '';
    }
    const { start, end } = period;
    const includeYears = new Date(start).getUTCFullYear() !== new Date(end).getUTCFullYear();
    const format = new Intl.DateTimeFormat(resolveAppLocale(locale), {
        day: 'numeric',
        month: includeYears ? 'short' : 'long',
        year: includeYears ? 'numeric' : undefined,
        timeZone: 'UTC',
    });
    return format.formatRange(start, end);
}

export function buildWeightHistoryTrend(
    entries: readonly WeightHistoryChartPoint[],
    period: WeightHistoryChartPeriod | null,
    options: { locale: string; displayWeight: (value: number) => number; goalKg: number | null },
): WeightHistoryTrend | null {
    const { locale, displayWeight, goalKg } = options;
    if (period === null) {
        return null;
    }
    const { start, end } = period;
    const series = entries.filter(point => point.timestamp >= start && point.timestamp <= end);
    const first = series[0];
    const last = series.at(-1);
    if (first === undefined || last === undefined) {
        return null;
    }
    const values = series.map(point => point.value);
    const minimum = displayWeight(Math.min(...values));
    const maximum = displayWeight(Math.max(...values));
    const average = displayWeight(values.reduce((sum, value) => sum + value, 0) / values.length);
    const delta = series.length === 1 ? null : displayWeight(last.value - first.value);
    const { grid, y } = verticalScale(minimum, maximum);
    const x = (time: number): number => (start === end ? PERCENT / 2 : ((time - start) / (end - start)) * PERCENT);
    const points = series.map(point => {
        const value = displayWeight(point.value);
        return { ...point, value, x: x(point.timestamp), y: y(value) };
    });
    return {
        points,
        ...paths(points),
        delta,
        icon: delta === null ? '' : delta > 0 ? 'trending_up' : delta < 0 ? 'trending_down' : 'trending_flat',
        minimum,
        maximum,
        average,
        dense: points.length > DENSE_COUNT,
        ticks: dateTicks(start, end, locale, x),
        grid,
        goalY: goalKg === null ? null : y(displayWeight(goalKg)),
    };
}

function verticalScale(
    minimum: number,
    maximum: number,
): {
    grid: WeightHistoryTrend['grid'];
    y: (value: number) => number;
} {
    const smallest = Math.max(MIN_STEP, (maximum - minimum) / GRID_INTERVALS);
    const unit = BASE ** Math.floor(Math.log10(smallest));
    const step =
        STEP_FACTORS.map(factor => unit * factor).find(
            candidate => candidate >= smallest && (Math.floor(minimum / candidate) + GRID_INTERVALS) * candidate >= maximum,
        ) ?? unit * BASE;
    const middle = (maximum + minimum) / 2;
    const low = Math.max(0, Math.round(middle / step - GRID_INTERVALS / 2) * step);
    return {
        grid: Array.from({ length: GRID_INTERVALS + 1 }, (_, i) => ({
            y: PERCENT - (i * PERCENT) / GRID_INTERVALS,
            value: low + i * step,
        })),
        y: value => PERCENT - ((value - low) * PERCENT) / (step * GRID_INTERVALS),
    };
}

function dateTicks(first: number, last: number, locale: string, x: (time: number) => number): WeightHistoryTrend['ticks'] {
    const days = (last - first) / DAY_MS;
    const intervals = Math.min(days, GRID_INTERVALS);
    const format = new Intl.DateTimeFormat(resolveAppLocale(locale), { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return Array.from({ length: intervals + 1 }, (_, i) => {
        const time = intervals === 0 ? first : first + Math.round((i * days) / intervals) * DAY_MS;
        return {
            x: x(time),
            label: format.format(time).replace(/\.$/u, ''),
            minor: i > 0 && i < intervals && intervals > 2 && (intervals < GRID_INTERVALS || i % 2 !== 0),
        };
    });
}

function paths(points: WeightHistoryTrend['points']): Pick<WeightHistoryTrend, 'line' | 'area'> {
    let line = '';
    let area = '';
    let start = 0;
    for (const [i, point] of points.entries()) {
        const next = points[i + 1];
        if (next !== undefined && next.timestamp - point.timestamp === DAY_MS) {
            continue;
        }
        if (i > start) {
            const section = `M${points
                .slice(start, i + 1)
                .map(p => `${p.x},${p.y}`)
                .join(' L')}`;
            line += section;
            area += `${section} V100 H${points[start]?.x} Z`;
        }
        start = i + 1;
    }
    return { line, area };
}

export function buildWeightEntryViewModels(entries: WeightEntry[], locale: string): WeightEntryViewModel[] {
    return entries.map(entry => ({
        entry,
        dateLabel: formatHistoryNumericDate(entry.date, locale),
    }));
}
