import { normalizeEndOfUtcDay, normalizeStartOfLocalDay, normalizeStartOfUtcDay } from '../../../shared/lib/local-date.utils';
import { MINUTES_PER_HOUR, MS_PER_HOUR, MS_PER_MINUTE } from '../../../shared/lib/time.constants';
import { dateInProfileZone, profileDayFormatter } from '../../../shared/platform/profile-calendar-day';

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

function zoneOffsetReader(timeZone: string): (instant: number) => number {
    const format = new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'longOffset' });
    return (instant: number): number => {
        const value = format.formatToParts(instant).find(part => part.type === 'timeZoneName')?.value;
        const match = /^GMT([+-])(\d{2}):(\d{2})$/.exec(value ?? '');
        return match === null ? 0 : (match[1] === '-' ? -1 : 1) * (Number(match[2]) * MINUTES_PER_HOUR + Number(match[3]));
    };
}

function offsetMinutes(timeZone: string, wallTime: number): number {
    const offsetAt = zoneOffsetReader(timeZone);
    // A DST transition may fall between UTC midnight and the selected zone's midnight.
    return offsetAt(wallTime - offsetAt(wallTime) * MS_PER_MINUTE);
}

function profileNoon(date: Date, timeZoneId: string): Date {
    const noon = getDashboardDateUtc(date).getTime() + NOON_HOUR * MS_PER_HOUR;
    return new Date(noon - offsetMinutes(timeZoneId, noon) * MS_PER_MINUTE);
}

export function dashboardMealInstant(selected: Date, timeZoneId: string, now = new Date()): Date {
    const offsetAt = zoneOffsetReader(timeZoneId);
    const currentOffset = offsetAt(now.getTime());
    const clock = new Date(now.getTime() + currentOffset * MS_PER_MINUTE);
    const wall = getDashboardDateUtc(selected).setUTCHours(clock.getUTCHours(), clock.getUTCMinutes());
    // Start from the current offset to preserve the second occurrence of a repeated minute today.
    const selectedOffset = offsetAt(wall - currentOffset * MS_PER_MINUTE);
    const instant = wall - selectedOffset * MS_PER_MINUTE;
    // A skipped wall-clock minute on a different day has no instant. Seed a valid time on that day.
    return offsetAt(instant) === selectedOffset ? new Date(instant) : profileNoon(selected, timeZoneId);
}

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
