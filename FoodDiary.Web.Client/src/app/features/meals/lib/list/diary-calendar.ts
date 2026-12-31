import { formatDateInputValue, normalizeStartOfLocalDay } from '../../../../shared/lib/local-date.utils';
import { resolveAppLocale } from '../../../../shared/lib/locale.constants';
import { dateInProfileZone } from '../../../../shared/platform/profile-calendar-day';
import type { MealListStructuredFilters } from './meal-list.facade';

export function calendarDay(value: Date, formatter: Intl.DateTimeFormat | null): Date {
    return formatter === null ? normalizeStartOfLocalDay(value) : dateInProfileZone(formatter, value.getTime());
}
export function shiftDay(value: Date, count: number): Date {
    const next = new Date(value);
    next.setDate(next.getDate() + count);
    return next;
}
export function diaryWeekStart(value: Date): Date {
    const daysPerWeek = 7;
    return shiftDay(value, -((value.getDay() + daysPerWeek - 1) % daysPerWeek));
}
export function diaryOpenPeriod(
    range: MealListStructuredFilters['dateRange'],
    language: string,
    currentYear: number | undefined,
    month: 'short' | 'long',
): { key: string; label: string } | null {
    if (range === null || (range.start !== null && range.end !== null)) {
        return null;
    }
    const date = range.start ?? range.end;
    if (date === null) {
        return null;
    }
    return {
        key: range.start === null ? 'MEAL_LIST.PERIOD_UNTIL' : 'MEAL_LIST.PERIOD_FROM',
        label: new Intl.DateTimeFormat(resolveAppLocale(language), {
            day: 'numeric',
            month,
            year: currentYear === date.getFullYear() ? undefined : 'numeric',
        }).format(date),
    };
}
export function isDiaryHistory(model: MealListStructuredFilters): boolean {
    return hasDiaryFilters(model) || isHistoryRange(model.dateRange);
}
function isHistoryRange(range: MealListStructuredFilters['dateRange']): boolean {
    return (
        range !== null &&
        (range.start === null || range.end === null || formatDateInputValue(range.start) !== formatDateInputValue(range.end))
    );
}
function hasDiaryFilters(model: MealListStructuredFilters): boolean {
    return (
        model.history === true ||
        Boolean(model.search) ||
        model.mealTypes.length > 0 ||
        model.hasAiSession !== null ||
        model.hasImage !== null ||
        model.caloriesFrom !== null ||
        model.caloriesTo !== null
    );
}
