import type { FastingSession } from '../models/fasting.data';
import { MAX_CYCLIC_DAYS } from './fasting.constants';
import { PERCENT_MULTIPLIER } from './nutrition.constants';
import { MS_PER_HOUR } from './time.constants';

export type FastingTimeline = {
    intermittent: boolean;
    eating: boolean;
    durationHours: number;
    elapsedMs: number;
    remainingMs: number;
    position: number;
    start: Date | null;
    end: Date | null;
};

// A planned end is a target, never a transition. Only the API can change the active occurrence.
export function buildFastingTimeline(session: FastingSession | null, elapsedMs: number): FastingTimeline {
    const durationHours = session?.plannedDurationHours ?? 0;
    const durationMs = durationHours * MS_PER_HOUR;
    const start = session === null ? Number.NaN : Date.parse(session.startedAtUtc);
    const elapsed = Math.max(0, elapsedMs);
    return {
        intermittent: session?.planType === 'Intermittent',
        eating: isEatingDay(session),
        durationHours,
        elapsedMs: elapsed,
        remainingMs: durationMs - elapsed,
        position: durationMs > 0 ? Math.min(PERCENT_MULTIPLIER, (elapsed / durationMs) * PERCENT_MULTIPLIER) : 0,
        start: Number.isFinite(start) ? new Date(start) : null,
        end: Number.isFinite(start) ? new Date(start + durationMs) : null,
    };
}

type CycleDay = { day: number; eating: boolean; current: boolean };

function isEatingDay(session: FastingSession | null): boolean {
    return session?.occurrenceKind === 'EatDay' || session?.occurrenceKind === 'EatingWindow';
}

export function buildFastingCycle(session: FastingSession | null): CycleDay[] {
    if (session?.planType !== 'Cyclic') {
        return [];
    }
    const fastDays = Math.min(MAX_CYCLIC_DAYS, Math.max(1, session.cyclicFastDays ?? 1));
    const eatDays = Math.min(MAX_CYCLIC_DAYS, Math.max(1, session.cyclicEatDays ?? 1));
    const phaseDay = Math.max(1, session.cyclicPhaseDayNumber ?? 1);
    const current = isEatingDay(session) ? fastDays + Math.min(eatDays, phaseDay) : Math.min(fastDays, phaseDay);
    return Array.from({ length: fastDays + eatDays }, (_, index) => ({
        day: index + 1,
        eating: index >= fastDays,
        current: index + 1 === current,
    }));
}
