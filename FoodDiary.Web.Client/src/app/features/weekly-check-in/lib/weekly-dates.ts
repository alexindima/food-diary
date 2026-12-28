import { MINUTES_PER_HOUR } from '../../../shared/lib/time.constants';

export const DAYS_PER_WEEK = 7;

export function addLocalDays(date: Date, days: number): Date {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function formatWeekRange(weekStart: Date, lang: string): string {
    const end = addLocalDays(weekStart, DAYS_PER_WEEK - 1);
    return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' }).formatRange(weekStart, end);
}

export function reminderOffsetMinutes(timeZone: string, instant: Date): number {
    const format = new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'longOffset' });
    const offset = format.formatToParts(instant).find(part => part.type === 'timeZoneName')?.value;
    const match = /^GMT([+-])(\d{2}):(\d{2})$/.exec(offset ?? '');
    return match === null ? 0 : (match[1] === '-' ? -1 : 1) * (Number(match[2]) * MINUTES_PER_HOUR + Number(match[3]));
}
