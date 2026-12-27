import { formatDateInputValue } from '../../../shared/lib/local-date.utils';
import {
    type DateRange,
    isNutritionTab,
    isStatisticsRange,
    MAX_PERIOD_OFFSET,
    type NutritionChartTab,
    type StatisticsRange,
} from './statistics-data-mapper';

export type StatisticsRouteQuery = {
    range: StatisticsRange;
    periodOffset?: number;
    nutritionTab: NutritionChartTab;
    customRange: DateRange | null;
};

export type StatisticsRouteParams = Readonly<Record<string, string | null | undefined>>;

export function firstStatisticsQueryValue(value: string | string[] | undefined): string | null {
    return (Array.isArray(value) ? value[0] : value) ?? null;
}

function readCalendarDate(value: string | null | undefined): Date | null {
    if (value === null || value === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return null;
    }
    const date = new Date(`${value}T00:00:00`);
    return !Number.isNaN(date.getTime()) && formatDateInputValue(date) === value ? date : null;
}

function readOffset(range: StatisticsRange, value: string | null | undefined): number {
    const offset = Number(value);
    return range !== 'custom' && Number.isInteger(offset) && offset >= -MAX_PERIOD_OFFSET && offset < 0 ? offset : 0;
}
function parseRange(start: Date | null, end: Date | null): DateRange | null {
    if (start === null || end === null) {
        return null;
    }
    return start <= end ? { start, end } : { start: end, end: start };
}
export function readStatisticsRouteQuery(params: StatisticsRouteParams, fallback: StatisticsRange = 'month'): StatisticsRouteQuery {
    const range = params['range'];
    const tab = params['nutritionTab'];
    const customRange = parseRange(readCalendarDate(params['dateFrom']), readCalendarDate(params['dateTo']));
    const preset = isStatisticsRange(range) && (range !== 'custom' || customRange !== null) ? range : fallback;
    return {
        range: preset,
        periodOffset: readOffset(preset, params['periodOffset']),
        nutritionTab: tab !== 'distribution' && isNutritionTab(tab) ? tab : 'macros',
        customRange: preset === 'custom' ? customRange : null,
    };
}

export function writeStatisticsRouteQuery(query: StatisticsRouteQuery): Record<string, string | null> {
    return {
        range: query.range,
        periodOffset: (query.periodOffset ?? 0) < 0 ? String(query.periodOffset) : null,
        nutritionTab: query.nutritionTab === 'macros' ? null : query.nutritionTab,
        dateFrom: query.range === 'custom' && query.customRange !== null ? formatDateInputValue(query.customRange.start) : null,
        dateTo: query.range === 'custom' && query.customRange !== null ? formatDateInputValue(query.customRange.end) : null,
    };
}
