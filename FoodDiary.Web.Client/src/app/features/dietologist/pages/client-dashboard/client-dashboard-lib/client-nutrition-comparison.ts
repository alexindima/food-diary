import { parseCalendarDateUtc } from '../../../../../shared/lib/local-date.utils';
import { MS_PER_DAY } from '../../../../../shared/lib/time.constants';
import type { ClientValueFormatting } from '../../../lib/client-value-formatting';
import type { ClientPeriodComparison } from '../../../lib/dietologist-dashboard.data';
import { type ClientNutritionDay, nutritionDays, periodLabel } from './client-nutrition-days';

type CalorieAverage = { count: number; total: number; value: number | null; incomplete: boolean };
export type ClientNutritionComparison = {
    currentLabel: string;
    previousLabel: string;
    current: CalorieAverage;
    previous: CalorieAverage;
    incomplete: boolean;
    byDay: ReadonlyMap<string, ClientNutritionDay>;
    change: string | null;
    percent: string | null;
    notice: string | null;
    includeYear: boolean;
};

export function recordedCalories(day: ClientNutritionDay | undefined): number | null {
    return day?.hasMeals === true ? (day.point?.calories ?? null) : null;
}

export function incompleteNutrition(day: ClientNutritionDay): boolean {
    return day.hasMeals === true && day.point?.hasIncompleteCaloriesOrMacros === true;
}

export function calorieAverage(days: readonly ClientNutritionDay[]): CalorieAverage {
    const values = days.map(recordedCalories).filter(value => value !== null);
    return {
        count: values.length,
        total: days.length,
        incomplete: days.some(incompleteNutrition),
        value: values.length > 0 ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null,
    };
}

export function comparisonDifference(
    current: number | null | undefined,
    previous: number | null | undefined,
    format: ClientValueFormatting,
): string | null {
    if (current === null || current === undefined || previous === null || previous === undefined) {
        return null;
    }
    // Keep the delta consistent with the whole kcal or grams on either side.
    const delta = Math.round(current) - Math.round(previous);
    return (delta > 0 ? '+' : '') + format.number(delta);
}

function adjacentPeriod(days: readonly ClientNutritionDay[], data: ClientPeriodComparison, locale: string): ClientNutritionDay[] | null {
    const start = parseCalendarDateUtc(days[0]?.key);
    const previousEnd = parseCalendarDateUtc(data.previousTo);
    if (start === null || previousEnd === null || start.getTime() - previousEnd.getTime() !== MS_PER_DAY) {
        return null;
    }
    const previous = nutritionDays(
        data.previousFrom,
        data.previousTo,
        data.days.map(point => ({ ...point, date: point.calendarDate })),
        locale,
    );
    return previous.length === days.length ? previous : null;
}

function percentChange(current: number | null, prior: number | null, locale: string): string | null {
    if (current === null || prior === null || prior <= 0) {
        return null;
    }
    return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' })
        .format((current - prior) / prior)
        .replace('-', '−');
}

function nutritionChange(
    current: CalorieAverage,
    previous: CalorieAverage,
    locale: string,
    format: ClientValueFormatting,
): Pick<ClientNutritionComparison, 'incomplete' | 'change' | 'percent'> {
    if (current.incomplete || previous.incomplete) {
        return { incomplete: true, change: null, percent: null };
    }
    return {
        incomplete: false,
        change: comparisonDifference(current.value, previous.value, format),
        percent: percentChange(current.value, previous.value, locale),
    };
}

export function compareNutrition(
    days: readonly ClientNutritionDay[],
    data: ClientPeriodComparison | null,
    locale: string,
    format: ClientValueFormatting,
): ClientNutritionComparison | null {
    if (data === null) {
        return null;
    }
    const previous = adjacentPeriod(days, data, locale);
    if (previous === null) {
        return null;
    }
    const currentAverage = calorieAverage(days);
    const previousAverage = calorieAverage(previous);
    const current = currentAverage.value;
    const prior = previousAverage.value;
    // Align whole periods first so an incomplete first week does not shift the following dates.
    const byDay = new Map<string, ClientNutritionDay>();
    if (prior !== null) {
        days.forEach((day, index) => {
            const match = previous[index];
            if (match !== undefined) {
                byDay.set(day.key, match);
            }
        });
    }
    const lastDate = days.at(-1)?.key ?? '';
    const includeYear = parseCalendarDateUtc(lastDate)?.getUTCFullYear() !== parseCalendarDateUtc(data.previousFrom)?.getUTCFullYear();
    const currentLabel = periodLabel(days[0]?.key ?? '', lastDate, locale, includeYear);
    const previousLabel = periodLabel(data.previousFrom, data.previousTo, locale, includeYear);
    return {
        includeYear,
        currentLabel,
        previousLabel,
        byDay,
        ...nutritionChange(currentAverage, previousAverage, locale, format),
        current: currentAverage,
        previous: previousAverage,
        notice: comparisonNotice(current, previousAverage.count, previousAverage.total),
    };
}

function comparisonNotice(current: number | null, priorDays: number, total: number): string | null {
    if (priorDays === 0) {
        return 'DIETOLOGIST_NUTRITION.COMPARE.EMPTY';
    }
    if (current === null) {
        return 'DIETOLOGIST_NUTRITION.COMPARE.CURRENT_EMPTY';
    }
    return priorDays < total ? 'DIETOLOGIST_NUTRITION.COMPARE.PARTIAL' : null;
}
