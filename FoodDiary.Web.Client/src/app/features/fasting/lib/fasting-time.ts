import { fastingDayKey, fastingTime } from '../../../shared/lib/fasting-time';
import { MS_PER_DAY, MS_PER_MINUTE } from '../../../shared/lib/time.constants';

export { fastingDateTime, fastingDayKey, fastingMinute, fastingTime } from '../../../shared/lib/fasting-time';

// Resolve a wall-clock minute using the offsets on either side of a DST change.
// A skipped minute has no match. For a repeated minute prefer the latest past instant.
export function resolveFastingStart(now: Date, yesterday: boolean, time: string | null, timeZone?: string): Date | null {
    if (time === null || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
        return null;
    }
    const day = Date.parse(fastingDayKey(now, timeZone)) - (yesterday ? MS_PER_DAY : 0);
    const dateKey = new Date(day).toISOString().split('T')[0];
    const wall = Date.parse(`${dateKey}T${time}:00Z`);
    for (const offset of [MS_PER_DAY, 0, -MS_PER_DAY]) {
        const probe = new Date(wall + offset);
        const local = Date.parse(`${fastingDayKey(probe, timeZone)}T${fastingTime(probe, timeZone)}:00Z`);
        const candidate = new Date(wall + probe.getTime() - local);
        if (
            candidate <= now &&
            now.getTime() - candidate.getTime() <= 2 * MS_PER_DAY &&
            fastingDayKey(candidate, timeZone) === dateKey &&
            fastingTime(candidate, timeZone) === time
        ) {
            return candidate;
        }
    }
    return null;
}

export function minuteInstant(date: Date): Date {
    return new Date(Math.floor(date.getTime() / MS_PER_MINUTE) * MS_PER_MINUTE);
}
