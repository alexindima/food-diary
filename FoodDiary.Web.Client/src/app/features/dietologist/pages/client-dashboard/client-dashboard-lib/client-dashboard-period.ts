import { parseLocalDateInputValue } from '../../../../../shared/lib/local-date.utils';
export const MAX_PERIOD_DAYS = 366;
const HOURS_PER_DAY = 24;
const MINUTES_PER_HOUR = 60;
const SECONDS_PER_MINUTE = 60;
const MILLISECONDS_PER_SECOND = 1000;
const MILLISECONDS_PER_DAY = HOURS_PER_DAY * MINUTES_PER_HOUR * SECONDS_PER_MINUTE * MILLISECONDS_PER_SECOND;

export type DashboardPeriod<T> = { dateFrom: T; dateTo: T };
export type DateFilterFormModel = DashboardPeriod<string>;
export type CalendarDay = { year: number; monthIndex: number; day: number };

function toCalendarDay(date: Date): CalendarDay {
    return { year: date.getFullYear(), monthIndex: date.getMonth(), day: date.getDate() };
}

export function toLocalDate({ year, monthIndex, day }: CalendarDay): Date {
    return new Date(year, monthIndex, day);
}

export function toCalendarPeriod({ dateFrom, dateTo }: DashboardPeriod<Date>): DashboardPeriod<CalendarDay> {
    return { dateFrom: toCalendarDay(dateFrom), dateTo: toCalendarDay(dateTo) };
}

export function recentPeriod(days: number, dateTo = new Date()): DashboardPeriod<Date> {
    return { dateFrom: addDays(dateTo, -(days - 1)), dateTo };
}

export function getSelectedPeriodValue(period: DashboardPeriod<CalendarDay>): DashboardPeriod<Date> {
    const { dateFrom, dateTo } = period;
    return { dateFrom: toLocalDate(dateFrom), dateTo: toLocalDate(dateTo) };
}

export function parsePeriod({ dateFrom, dateTo }: DateFilterFormModel): DashboardPeriod<Date> | null {
    const parsedFrom = parseLocalDateInputValue(dateFrom);
    const parsedTo = parseLocalDateInputValue(dateTo);
    if (parsedFrom === null || parsedTo === null || parsedFrom > parsedTo || addDays(parsedFrom, MAX_PERIOD_DAYS) <= parsedTo) {
        return null;
    }

    return { dateFrom: parsedFrom, dateTo: parsedTo };
}

export function getSelectedPeriodLength(selected: DashboardPeriod<CalendarDay>): number {
    const period = getSelectedPeriodValue(selected);
    return Math.max(1, Math.round((period.dateTo.getTime() - period.dateFrom.getTime()) / MILLISECONDS_PER_DAY) + 1);
}

export function addDays(date: Date, days: number): Date {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
}
