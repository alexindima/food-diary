import { MINUTES_PER_HOUR, MS_PER_DAY } from './time.constants';

export function fastingMinute(instant: Date, timeZone?: string): number {
    const [hours, minutes] = fastingTime(instant, timeZone).split(':');
    return Number(hours) * MINUTES_PER_HOUR + Number(minutes);
}

export function fastingDayKey(instant: Date, timeZone?: string): string {
    return new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
}

export function fastingTime(instant: Date, timeZone?: string): string {
    return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(instant);
}

export function fastingDayDistance(instant: Date, relativeTo: Date, timeZone?: string): number {
    return (Date.parse(fastingDayKey(instant, timeZone)) - Date.parse(fastingDayKey(relativeTo, timeZone))) / MS_PER_DAY;
}

export function fastingDateTime(instant: Date, relativeTo: Date, locale: string, timeZone?: string): string {
    const distance = fastingDayDistance(instant, relativeTo, timeZone);
    const day =
        Math.abs(distance) <= 1
            ? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(distance, 'day')
            : new Intl.DateTimeFormat(locale, { timeZone, day: 'numeric', month: 'short' }).format(instant);
    return `${day.charAt(0).toLocaleUpperCase(locale)}${day.slice(1)}, ${fastingTime(instant, timeZone)}`;
}
