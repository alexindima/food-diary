import { MAX_CYCLIC_DAYS, MAX_INTERMITTENT_FAST_HOURS } from '../../../../shared/lib/fasting.constants';
import { PERCENT_MULTIPLIER } from '../../../../shared/lib/nutrition.constants';
import { HOURS_PER_DAY, MS_PER_DAY, MS_PER_HOUR } from '../../../../shared/lib/time.constants';
import type { FastingSession } from '../../../../shared/models/fasting.data';

const MAX_SEGMENTS = 36;
export type DashboardFastingTimeline = {
    intermittent: boolean;
    eating: boolean;
    fastHours: number;
    durationHours: number;
    elapsedMs: number;
    remainingMs: number;
    position: number;
    start: Date | null;
    end: Date | null;
};

type FastingScale = { step: number; segments: Array<{ offset: number; hours: number }> };
type CycleDay = { day: number; eating: boolean; current: boolean };
type Phase = Pick<DashboardFastingTimeline, 'intermittent' | 'fastHours' | 'eating' | 'elapsedMs' | 'durationHours'>;

function currentPhase(session: FastingSession | null, elapsedMs: number): Phase {
    if (session?.planType !== 'Intermittent' || session.endedAtUtc !== null) {
        return {
            intermittent: false,
            fastHours: 0,
            eating: isEatingDay(session),
            elapsedMs,
            durationHours: session?.plannedDurationHours ?? 0,
        };
    }
    // Intermittent cycles repeat by elapsed hours. Cyclic plans change only on a server-confirmed occurrence.
    const fastHours = Math.min(MAX_INTERMITTENT_FAST_HOURS, Math.max(1, session.initialPlannedDurationHours));
    const cycleElapsed = elapsedMs % MS_PER_DAY;
    const eating = cycleElapsed >= fastHours * MS_PER_HOUR;
    return {
        intermittent: true,
        fastHours,
        eating,
        elapsedMs: eating ? cycleElapsed - fastHours * MS_PER_HOUR : cycleElapsed,
        durationHours: eating ? HOURS_PER_DAY - fastHours : fastHours,
    };
}

export function buildDashboardFastingTimeline(session: FastingSession | null, elapsedMs: number): DashboardFastingTimeline {
    const phase = currentPhase(session, elapsedMs);
    const durationMs = phase.durationHours * MS_PER_HOUR;
    const start = session === null ? Number.NaN : Date.parse(session.startedAtUtc) + elapsedMs - phase.elapsedMs;
    return {
        ...phase,
        remainingMs: durationMs - phase.elapsedMs,
        position: durationMs > 0 ? Math.min(PERCENT_MULTIPLIER, (phase.elapsedMs / durationMs) * PERCENT_MULTIPLIER) : 0,
        start: Number.isFinite(start) ? new Date(start) : null,
        end: Number.isFinite(start) ? new Date(start + durationMs) : null,
    };
}

export function buildFastingScale(hours: number): FastingScale {
    const step = Math.max(1, Math.ceil(hours / MAX_SEGMENTS));
    return {
        step,
        segments: Array.from({ length: Math.ceil(hours / step) }, (_, index) => ({
            offset: index * step,
            hours: Math.min(step, hours - index * step),
        })),
    };
}

function isEatingDay(session: FastingSession | null): boolean {
    return session?.occurrenceKind === 'EatDay' || session?.occurrenceKind === 'EatingWindow';
}

export function buildDashboardFastingCycle(session: FastingSession | null): CycleDay[] {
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
