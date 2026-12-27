import { formatDateInputValue } from '../../../shared/lib/local-date.utils';
import { type CustomPeriod, readCustomPeriod } from './statistics-custom-period';
import {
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
    customRange: CustomPeriod | null;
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
export function readStatisticsRouteQuery(
    params: StatisticsRouteParams,
    fallback: StatisticsRange = 'month',
): Required<StatisticsRouteQuery> {
    const range = params['range'];
    const tab = params['nutritionTab'];
    const customRange = readCustomPeriod(readCalendarDate(params['dateFrom']), readCalendarDate(params['dateTo']), params['stepDays']);
    const preset = isStatisticsRange(range) && (range !== 'custom' || customRange !== null) ? range : fallback;
    return {
        range: preset,
        periodOffset: readOffset(preset, params['periodOffset']),
        nutritionTab: tab !== 'distribution' && isNutritionTab(tab) ? tab : 'macros',
        customRange: preset === 'custom' ? customRange : null,
    };
}

export function writeStatisticsRouteQuery(query: StatisticsRouteQuery): Record<string, string | null> {
    const custom = query.range === 'custom' ? query.customRange : null;
    return {
        range: query.range,
        periodOffset: (query.periodOffset ?? 0) < 0 ? String(query.periodOffset) : null,
        nutritionTab: query.nutritionTab === 'macros' ? null : query.nutritionTab,
        dateFrom: custom === null ? null : formatDateInputValue(custom.start),
        dateTo: custom === null ? null : formatDateInputValue(custom.end),
        stepDays: custom?.stepDays === undefined ? null : String(custom.stepDays),
    };
}
