import type { FastingSession } from '../models/fasting.data';
import { PERCENT_MULTIPLIER } from './nutrition.constants';
import { HOURS_PER_DAY, MS_PER_HOUR } from './time.constants';

export type FastingInterval = {
    kind: 'food' | 'break';
    start: Date;
    end: Date;
    hours: number;
    elapsedMs: number;
    remainingMs: number;
    progress: number;
};

// A daily window starts at the confirmed end, not the originally planned time.
// The selected plan must still match. Editing a custom start takes precedence.
export function dailyWindow(last: FastingSession | undefined, fastHours: number, now: Date): FastingInterval | null {
    if (
        last?.planType !== 'Intermittent' ||
        last.occurrenceKind !== 'FastingWindow' ||
        last.endedAtUtc === null ||
        (last.status !== 'Completed' && last.status !== 'Interrupted') ||
        last.plannedDurationHours !== fastHours
    ) {
        return null;
    }
    const interval = intervalFrom('food', Date.parse(last.endedAtUtc), fastHours, now);
    return interval !== null && interval.remainingMs > 0 ? interval : null;
}

// In a cycle the food window is only part of a full day. The next day still
// requires an explicit action, even when the suggested break has expired.
export function cycleBreak(session: FastingSession, now: Date): FastingInterval | null {
    if (session.planType !== 'Cyclic' || session.occurrenceKind !== 'EatDay' || session.endedAtUtc !== null) {
        return null;
    }
    const window = session.plannedDurationHours;
    return intervalFrom('break', Date.parse(session.startedAtUtc) + window * MS_PER_HOUR, window, now);
}

function intervalFrom(kind: FastingInterval['kind'], start: number, priorHours: number, now: Date): FastingInterval | null {
    const hours = HOURS_PER_DAY - priorHours;
    const elapsedMs = now.getTime() - start;
    if (!Number.isFinite(elapsedMs) || elapsedMs < 0 || priorHours <= 0 || hours <= 0) {
        return null;
    }
    const durationMs = hours * MS_PER_HOUR;
    return {
        kind,
        start: new Date(start),
        end: new Date(start + durationMs),
        hours,
        elapsedMs,
        remainingMs: Math.max(0, durationMs - elapsedMs),
        progress: Math.min(1, elapsedMs / durationMs) * PERCENT_MULTIPLIER,
    };
}
