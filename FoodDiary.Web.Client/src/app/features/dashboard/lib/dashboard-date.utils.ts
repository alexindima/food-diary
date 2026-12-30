import { normalizeEndOfUtcDay, normalizeStartOfLocalDay, normalizeStartOfUtcDay } from '../../../shared/lib/local-date.utils';
import { dateInProfileZone, profileDayFormatter } from '../../../shared/platform/profile-calendar-day';
import { offsetMinutes, profileNoon } from '../../../shared/platform/profile-instant';

const DATE_YEAR_LENGTH = 4;
const NOON_HOUR = 12;
const START_OF_DAY_MINUTE = 0;
const START_OF_DAY_SECOND = 0;

export function parseDashboardDate(value: string | null): Date | null {
    if (value === null || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return null;
    }
    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.getTime())) {
        return null;
    }
    const formatted = `${date.getFullYear().toString().padStart(DATE_YEAR_LENGTH, '0')}-${(date.getMonth() + 1).toString().padStart(2, '0')}-${date.getDate().toString().padStart(2, '0')}`;
    return formatted === value ? date : null;
}

export function normalizeDate(date: Date): Date {
    return normalizeStartOfLocalDay(date);
}

export function getDashboardDateUtc(date: Date): Date {
    return normalizeStartOfUtcDay(date);
}

export { profileMealInstant as dashboardMealInstant } from '../../../shared/platform/profile-instant';

export function dashboardDayQuery(selected: Date, timeZoneId: string): { date: Date; timeZoneId: string; timeZoneOffsetMinutes: number } {
    const date = getDashboardDateUtc(selected);
    return { date, timeZoneId, timeZoneOffsetMinutes: offsetMinutes(timeZoneId, date.getTime()) };
}

export function getHydrationDateUtc(date: Date, now: Date = new Date(), timeZoneId?: string): Date {
    const format = profileDayFormatter(timeZoneId);
    const today = format === null ? normalizeDate(now) : dateInProfileZone(format, now.getTime());
    if (normalizeDate(date).getTime() === today.getTime()) {
        return new Date(now);
    }
    if (format !== null) {
        return profileNoon(date, format.resolvedOptions().timeZone);
    }
    return new Date(date.getFullYear(), date.getMonth(), date.getDate(), NOON_HOUR, START_OF_DAY_MINUTE, START_OF_DAY_SECOND);
}

export function normalizeStartOfDayUtc(date: Date): Date {
    return normalizeStartOfUtcDay(date);
}

export function normalizeEndOfDayUtc(date: Date): Date {
    return normalizeEndOfUtcDay(date);
}

export function getWeightTrendRange(selectedDate: Date, trendDays: number): { start: Date; end: Date } {
    const end = selectedDate;
    const start = new Date(end);
    start.setDate(start.getDate() - (trendDays - 1));

    return {
        start: normalizeStartOfDayUtc(start),
        end: normalizeEndOfDayUtc(end),
    };
}
