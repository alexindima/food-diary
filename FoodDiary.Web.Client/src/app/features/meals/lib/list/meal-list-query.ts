import type { ParamMap } from '@angular/router';
import type { FdUiDateRangeValue } from 'fd-ui-kit';

import { readCalories } from '../../../../shared/lib/calorie-filter';
import { formatDateInputValue, parseLocalDateInputValue } from '../../../../shared/lib/local-date.utils';
import { normalizeMealType } from '../../../../shared/lib/meal-type.util';
import { type CalendarDate, calendarDate } from '../../../../shared/models/semantics/date-value';
import { readPaginationPage } from '../../../../shared/navigation/pagination-query.utils';

export type MealListStructuredFilters = {
    history?: boolean;
    search?: string;
    diaryDate?: string;
    stripStart?: string;
    timeZoneId?: string;
    dateRange: FdUiDateRangeValue | null;
    mealTypes: string[];
    caloriesFrom: number | null;
    caloriesTo: number | null;
    hasImage: boolean | null;
    hasAiSession: boolean | null;
};

export type MealListQuery = MealListStructuredFilters & { page: number };

export function singleMealDiaryDay(dateFrom: string | undefined, dateTo: string | undefined): CalendarDate | null {
    return dateFrom !== undefined && dateFrom === dateTo && readDay(dateFrom) !== null ? calendarDate(dateFrom) : null;
}

const MAX_SEARCH_LENGTH = 128;
function diaryView(params: ParamMap): Pick<MealListQuery, 'history' | 'search'> {
    return {
        history: params.get('view') === 'history' || readPaginationPage(params.get('page')) > 1,
        search: params.get('search')?.trim().slice(0, MAX_SEARCH_LENGTH) ?? '',
    };
}
export function readMealListQuery(params: ParamMap): MealListQuery {
    const start = readDay(params.get('dateFrom'));
    const end = readDay(params.get('dateTo'));
    const caloriesFrom = readCalories(params.get('caloriesFrom'));
    const caloriesTo = readCalories(params.get('caloriesTo'));
    return {
        ...diaryView(params),
        page: readPaginationPage(params.get('page')),
        dateRange: start === null && end === null ? null : { start: start !== null && end !== null && start > end ? null : start, end },
        mealTypes: [
            ...new Set(
                params
                    .getAll('mealTypes')
                    .flatMap(value => value.split(','))
                    .map(normalizeMealType),
            ),
        ]
            .filter(value => value !== null)
            .sort(),
        caloriesFrom: caloriesFrom !== null && caloriesTo !== null && caloriesFrom > caloriesTo ? null : caloriesFrom,
        caloriesTo,
        hasImage: readBoolean(params.get('hasImage')),
        hasAiSession: readBoolean(params.get('hasAiSession')),
    };
}

function writeView(query: MealListQuery): Record<string, string | null> {
    const text = query.search?.trim() ?? '';
    return { view: query.history === true ? 'history' : null, search: text.length > 0 ? text : null };
}
export function writeMealListQuery(query: MealListQuery): Record<string, string | null> {
    return {
        ...writeView(query),
        page: query.page === 1 ? null : String(query.page),
        dateFrom: writeDay(query.dateRange?.start),
        dateTo: writeDay(query.dateRange?.end),
        mealTypes: query.mealTypes.length > 0 ? [...new Set(query.mealTypes)].sort().join(',') : null,
        caloriesFrom: query.caloriesFrom === null ? null : String(query.caloriesFrom),
        caloriesTo: query.caloriesTo === null ? null : String(query.caloriesTo),
        hasImage: query.hasImage === null ? null : String(query.hasImage),
        hasAiSession: query.hasAiSession === null ? null : String(query.hasAiSession),
    };
}

export function mealListQueryKey(query: MealListQuery): string {
    return JSON.stringify(writeMealListQuery(query));
}

function readDay(value: string | null): Date | null {
    if (value === null || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return null;
    }
    const day = parseLocalDateInputValue(value);
    return day !== null && formatDateInputValue(day) === value ? day : null;
}

function writeDay(value: Date | null | undefined): string | null {
    return value === null || value === undefined ? null : formatDateInputValue(value);
}

function readBoolean(value: string | null): boolean | null {
    return value === 'true' || value === 'false' ? value === 'true' : null;
}
