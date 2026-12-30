import { normalizeStartOfUtcDay } from '../lib/local-date.utils';
import { MINUTES_PER_HOUR, MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE } from '../lib/time.constants';
const NOON_HOUR = 12;
function zoneOffsetReader(timeZone: string): (instant: number) => number {
    const format = new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'longOffset' });
    return (instant: number): number => {
        const value = format.formatToParts(instant).find(part => part.type === 'timeZoneName')?.value;
        const match = /^GMT([+-])(\d{2}):(\d{2})$/.exec(value ?? '');
        return match === null ? 0 : (match[1] === '-' ? -1 : 1) * (Number(match[2]) * MINUTES_PER_HOUR + Number(match[3]));
    };
}

export function offsetMinutes(timeZone: string, wallTime: number): number {
    const offsetAt = zoneOffsetReader(timeZone);
    // A DST transition may fall between UTC midnight and the selected zone's midnight.
    return offsetAt(wallTime - offsetAt(wallTime) * MS_PER_MINUTE);
}

export function profileNoon(date: Date, timeZoneId: string): Date {
    const noon = normalizeStartOfUtcDay(date).getTime() + NOON_HOUR * MS_PER_HOUR;
    return new Date(noon - offsetMinutes(timeZoneId, noon) * MS_PER_MINUTE);
}

export function profileMealInstant(selected: Date, timeZoneId: string, now = new Date()): Date {
    const offsetAt = zoneOffsetReader(timeZoneId);
    const currentOffset = offsetAt(now.getTime());
    const clock = new Date(now.getTime() + currentOffset * MS_PER_MINUTE);
    const wall = normalizeStartOfUtcDay(selected).setUTCHours(clock.getUTCHours(), clock.getUTCMinutes());
    // Start from the current offset to preserve the second occurrence of a repeated minute today.
    const selectedOffset = offsetAt(wall - currentOffset * MS_PER_MINUTE);
    const instant = wall - selectedOffset * MS_PER_MINUTE;
    // A skipped wall-clock minute on a different day has no instant. Seed a valid time on that day.
    return offsetAt(instant) === selectedOffset ? new Date(instant) : profileNoon(selected, timeZoneId);
}

export function profileWallTime(selected: Date, timeZoneId: string, hours: number, minutes: number): Date | null {
    const wall = normalizeStartOfUtcDay(selected).setUTCHours(hours, minutes);
    return fromWallTime(wall, timeZoneId);
}

function fromWallTime(wall: number, timeZoneId: string): Date | null {
    const offsetAt = zoneOffsetReader(timeZoneId);
    const offset = offsetMinutes(timeZoneId, wall);
    const instant = wall - offset * MS_PER_MINUTE;
    return offsetAt(instant) === offset ? new Date(instant) : null;
}

// A wall clock is a pair of input strings, never a device-local Date. The same
// minute can be valid in the profile zone and skipped on the device.
export function profileInputFields(instant: Date, zone: string): { date: string; time: string } {
    const timestamp = instant.getTime();
    const wall = new Date(timestamp + zoneOffsetReader(zone)(timestamp) * MS_PER_MINUTE);
    const [date = '', clock = ''] = wall.toISOString().split('T');
    return { date, time: clock.slice(0, 'HH:mm'.length) };
}

export function parseProfileInput(date: string, time: string, zone: string, original?: Date): Date | null {
    const stamp = `${date}T${time}:00.000Z`;
    const wall = new Date(stamp);
    if (!Number.isFinite(wall.getTime()) || wall.toISOString() !== stamp) {
        return null;
    }
    // Preserve both the original sub-minute precision and the chosen fold of a repeated hour.
    if (original !== undefined && Number.isFinite(original.getTime())) {
        const fields = profileInputFields(original, zone);
        if (fields.date === date && fields.time === time) {
            return original;
        }
    }
    return fromWallTime(wall.getTime(), zone);
}

// Resolve local boundaries separately. Midnight can be skipped or repeated.
export function profileStartOfDay(day: Date, zone: string): Date {
    const midnight = normalizeStartOfUtcDay(day).getTime();
    const at = zoneOffsetReader(zone);
    const offset = at(midnight - MS_PER_DAY);
    const guess = midnight - offset * MS_PER_MINUTE;
    if (at(guess) === offset && at(guess - 1) === offset) {
        return new Date(guess);
    }
    const current = midnight - offsetMinutes(zone, midnight) * MS_PER_MINUTE;
    if (at(current) === at(current - 1) && current + at(current) * MS_PER_MINUTE === midnight && guess >= current) {
        return new Date(current);
    }
    let low = midnight - MS_PER_DAY,
        high = midnight + MS_PER_DAY;
    while (high - low > 1) {
        const middle = Math.floor((low + high) / 2);
        if (middle + at(middle) * MS_PER_MINUTE < midnight) {
            low = middle;
        } else {
            high = middle;
        }
    }
    return new Date(high);
}
