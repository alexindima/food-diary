import { fastingDayDistance, fastingDayKey, fastingTime } from '../../../shared/lib/fasting-time';
import { MS_PER_DAY, MS_PER_MINUTE } from '../../../shared/lib/time.constants';

export { fastingDateTime, fastingDayKey, fastingMinute, fastingTime } from '../../../shared/lib/fasting-time';

const MAX_START_AGE = 2 * MS_PER_DAY;

export function fastingStartIssue(
    start: Date | null,
    now: Date,
    timeZone?: string,
    previousEnd?: string | null,
): 'FASTING.PLAN.INVALID_TIME' | 'FASTING.PLAN.OVERLAP' | null {
    // Both limits apply: yesterday in the profile zone can be more than 48 hours ago after a fall-back.
    if (
        start === null ||
        !Number.isFinite(start.getTime()) ||
        start > now ||
        now.getTime() - start.getTime() > MAX_START_AGE ||
        fastingDayDistance(start, now, timeZone) < -1
    ) {
        return 'FASTING.PLAN.INVALID_TIME';
    }
    return typeof previousEnd === 'string' && start.getTime() < Date.parse(previousEnd) ? 'FASTING.PLAN.OVERLAP' : null;
}

export function fastingStartDayKey(now: Date, yesterday: boolean, timeZone?: string): string {
    const today = fastingDayKey(now, timeZone);
    if (!yesterday) {
        return today;
    }
    return new Date(Date.parse(today) - MS_PER_DAY).toISOString().slice(0, today.length);
}

// Resolve a wall-clock minute using the offsets on either side of a DST change.
// A skipped minute has no match. For a repeated minute prefer the latest past instant.
export function resolveFastingStart(now: Date, yesterday: boolean, time: string | null, timeZone?: string): Date | null {
    if (time === null || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
        return null;
    }
    const dateKey = fastingStartDayKey(now, yesterday, timeZone);
    const wall = Date.parse(`${dateKey}T${time}:00Z`);
    for (const offset of [MS_PER_DAY, 0, -MS_PER_DAY]) {
        const probe = new Date(wall + offset);
        const local = Date.parse(`${fastingDayKey(probe, timeZone)}T${fastingTime(probe, timeZone)}:00Z`);
        const candidate = new Date(wall + probe.getTime() - local);
        if (
            fastingDayKey(candidate, timeZone) === dateKey &&
            fastingTime(candidate, timeZone) === time &&
            fastingStartIssue(candidate, now, timeZone) === null
        ) {
            return candidate;
        }
    }
    return null;
}

export function minuteInstant(date: Date): Date {
    return new Date(Math.floor(date.getTime() / MS_PER_MINUTE) * MS_PER_MINUTE);
}
