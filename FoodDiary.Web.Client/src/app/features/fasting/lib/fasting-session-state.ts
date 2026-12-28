import { EMPTY_FASTING_DURATION_HOURS, MIN_FASTING_HOURS } from '../../../shared/lib/fasting.constants';
import { PERCENT_MULTIPLIER } from '../../../shared/lib/nutrition.constants';
import { MINUTES_PER_HOUR, MS_PER_HOUR, MS_PER_MINUTE } from '../../../shared/lib/time.constants';
import type { FastingSession } from '../../../shared/models/fasting.data';

const DURATION_ROUNDING_FACTOR = 10;

export type FastingConfirmationKeys = {
    titleKey: string;
    messageKey: string;
    actionKey: string;
};

const END_CONFIRMATION_KEYS = {
    Intermittent: {
        titleKey: 'FASTING.END_CONFIRM_TITLE',
        messageKey: 'FASTING.END_CONFIRM_MESSAGE',
        actionKey: 'FASTING.END_FAST',
    },
    Extended: {
        titleKey: 'FASTING.INTERRUPT_CONFIRM_TITLE',
        messageKey: 'FASTING.INTERRUPT_CONFIRM_MESSAGE',
        actionKey: 'FASTING.INTERRUPT_FAST',
    },
    Cyclic: {
        titleKey: 'FASTING.STOP_CYCLE_CONFIRM_TITLE',
        messageKey: 'FASTING.STOP_CYCLE_CONFIRM_MESSAGE',
        actionKey: 'FASTING.STOP_CYCLE',
    },
} satisfies Record<FastingSession['planType'], FastingConfirmationKeys>;

export function fastingEndKeys(session: FastingSession, now: Date): FastingConfirmationKeys {
    const reached = calculateFastingElapsedMs(session, now) >= session.plannedDurationHours * MS_PER_HOUR;
    if (reached && session.planType === 'Extended') {
        return END_CONFIRMATION_KEYS.Intermittent;
    }
    return END_CONFIRMATION_KEYS[session.planType];
}

export function cyclicDayView(session: FastingSession): { key: string; position: string | null; nextKey: string } | null {
    if (session.planType !== 'Cyclic' || (session.occurrenceKind !== 'FastDay' && session.occurrenceKind !== 'EatDay')) {
        return null;
    }
    const [key, other, phaseLength] =
        session.occurrenceKind === 'EatDay'
            ? (['FASTING.EAT_DAY', 'FASTING.FAST_DAY', session.cyclicEatDays] as const)
            : (['FASTING.FAST_DAY', 'FASTING.EAT_DAY', session.cyclicFastDays] as const);
    const day = session.cyclicPhaseDayNumber;
    const total = session.cyclicPhaseDayTotal ?? phaseLength;
    if (total === null) {
        return { key, position: null, nextKey: other };
    }
    return {
        key,
        position: day === null ? null : `${day}/${total}`,
        nextKey: (day ?? 1) < total ? key : other,
    };
}

export function getFastingDurationDisplay(session: FastingSession, now = new Date()): { value: number; unitKey: string; minutes?: number } {
    const total = Math.floor(calculateFastingElapsedMs(session, now) / MS_PER_MINUTE);
    if (total < MINUTES_PER_HOUR) {
        return { value: total, unitKey: 'FASTING.MINUTES' };
    }
    const minutes = total % MINUTES_PER_HOUR;
    return { value: Math.floor(total / MINUTES_PER_HOUR), unitKey: minutes > 0 ? 'FASTING.HOURS_WITH_MINUTES' : 'FASTING.HOURS', minutes };
}

export function isFastingEndedEarly(session: FastingSession): boolean {
    return (
        session.status === 'Completed' &&
        session.endedAtUtc !== null &&
        calculateFastingElapsedMs(session) < session.plannedDurationHours * MS_PER_HOUR
    );
}

/** Pass a clock to include elapsed time for an active session. */
export function calculateFastingElapsedMs(session: FastingSession | null, now?: Date): number {
    if (session === null) {
        return 0;
    }

    const start = new Date(session.startedAtUtc).getTime();
    const end = session.endedAtUtc !== null ? new Date(session.endedAtUtc).getTime() : (now?.getTime() ?? start);
    if (Number.isNaN(start) || Number.isNaN(end)) {
        return 0;
    }

    return Math.max(0, end - start);
}

export function calculateFastingProgressPercent(elapsedMs: number, totalMs: number): number {
    if (totalMs <= 0) {
        return 0;
    }

    return Math.min((Math.max(0, elapsedMs) / totalMs) * PERCENT_MULTIPLIER, PERCENT_MULTIPLIER);
}

export function calculateMaxReducibleFastingHours(session: FastingSession | null, elapsedMs: number, totalMs: number): number {
    if (session?.endedAtUtc !== null) {
        return EMPTY_FASTING_DURATION_HOURS;
    }

    const maxByRemainingTime = Math.floor(Math.max(0, totalMs - elapsedMs) / MS_PER_HOUR);
    const maxByMinimumDuration = Math.max(EMPTY_FASTING_DURATION_HOURS, session.plannedDurationHours - MIN_FASTING_HOURS);
    return Math.min(maxByRemainingTime, maxByMinimumDuration);
}

export function getFastingSessionDurationHours(session: FastingSession): number {
    const elapsedMs = calculateFastingElapsedMs(session);
    return Math.round((elapsedMs / MS_PER_HOUR) * DURATION_ROUNDING_FACTOR) / DURATION_ROUNDING_FACTOR;
}
