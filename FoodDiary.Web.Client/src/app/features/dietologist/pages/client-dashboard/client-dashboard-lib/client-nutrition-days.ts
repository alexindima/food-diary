import { parseCalendarDateUtc } from '../../../../../shared/lib/local-date.utils';
import { MS_PER_DAY } from '../../../../../shared/lib/time.constants';
import type { WeeklyCaloriesPoint } from '../../../../../shared/models/dashboard.data';
import { type CalendarDate, calendarDate } from '../../../../../shared/models/semantics/date-value';
import { MAX_PERIOD_DAYS } from './client-dashboard-period';

export const WEEK_LENGTH = 7;

const DATE_LENGTH = 10;

export type ClientNutritionDay = {
    key: CalendarDate;
    weekday: string;
    day: string;
    label: string;
    point?: WeeklyCaloriesPoint;
    hasMeals: boolean | null;
};

export function periodLabel(from: string, to: string, language: string, includeYear = false): string {
    const start = parseCalendarDateUtc(from);
    const end = parseCalendarDateUtc(to);
    if (start === null || end === null || start > end) {
        return '';
    }
    const format = new Intl.DateTimeFormat(language, {
        day: 'numeric',
        month: 'short',
        year: includeYear || start.getUTCFullYear() !== end.getUTCFullYear() ? 'numeric' : undefined,
        timeZone: 'UTC',
    });
    return format.formatRange(start, end);
}

function recorded(point: WeeklyCaloriesPoint | undefined): boolean | null {
    if (point === undefined) {
        return null;
    }
    // Older reports do not distinguish an empty day from a logged zero-calorie meal.
    return point.hasMeals ?? [point.calories, point.proteins, point.fats, point.carbs, point.fiber].some(value => (value ?? 0) > 0);
}

export function nutritionDays(from: string, to: string, points: readonly WeeklyCaloriesPoint[], language: string): ClientNutritionDay[] {
    const start = parseCalendarDateUtc(from);
    const end = parseCalendarDateUtc(to);
    if (start === null || end === null || start > end) {
        return [];
    }
    const count = (end.getTime() - start.getTime()) / MS_PER_DAY + 1;
    if (count > MAX_PERIOD_DAYS) {
        return [];
    }
    const byDay = new Map(points.map(point => [point.calendarDate ?? point.date.slice(0, DATE_LENGTH), point]));
    const weekday = new Intl.DateTimeFormat(language, { weekday: 'short', timeZone: 'UTC' });
    const date = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long', timeZone: 'UTC' });
    return Array.from({ length: count }, (_, index) => {
        const instant = new Date(start.getTime() + index * MS_PER_DAY);
        const key = calendarDate(instant.toISOString().slice(0, DATE_LENGTH));
        const point = byDay.get(key);
        return {
            key,
            point,
            weekday: weekday.format(instant),
            day: String(instant.getUTCDate()),
            label: date.format(instant),
            hasMeals: recorded(point),
        };
    });
}

// Anchor the last week to the end of the period, even for ranges such as 30 days.
export function nutritionWeek(
    days: readonly ClientNutritionDay[],
    selected: string,
): { days: ClientNutritionDay[]; previous?: CalendarDate; next?: CalendarDate } {
    const index = days.findIndex(day => day.key === selected);
    const active = index === -1 ? days.length - 1 : index;
    const end = days.length - Math.floor((days.length - 1 - active) / WEEK_LENGTH) * WEEK_LENGTH;
    const start = Math.max(0, end - WEEK_LENGTH);
    return {
        days: days.slice(start, end),
        previous: start > 0 ? days[start - 1]?.key : undefined,
        next: days[end]?.key,
    };
}

export function nearestRecordedDay(days: readonly ClientNutritionDay[], selected: string): ClientNutritionDay | undefined {
    const recordedDays = days.filter(day => day.hasMeals === true && day.key !== selected);
    return recordedDays.find(day => day.key > selected) ?? recordedDays.at(-1);
}
