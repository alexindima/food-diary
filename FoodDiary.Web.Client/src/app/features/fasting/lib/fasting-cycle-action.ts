import { buildFastingCycle } from '../../../shared/lib/fasting-timeline';
import { HOURS_PER_DAY, MS_PER_HOUR } from '../../../shared/lib/time.constants';
import type { FastingSession } from '../../../shared/models/fasting.data';
import { calculateFastingElapsedMs } from './fasting-session-state';

type CycleTargets = { currentDay: number; eating: boolean; phaseDay: number; nextDay: number | null; total: number };
type Advance = {
    samePhase: boolean;
    day: number;
    total: number;
    titleKey: string;
    messageKey: string;
    actionKey: string;
};

function isCycleDay(session: FastingSession): boolean {
    return session.planType === 'Cyclic' && (session.occurrenceKind === 'FastDay' || session.occurrenceKind === 'EatDay');
}

export function cycleTargets(session: FastingSession | null): CycleTargets | null {
    if (session?.status !== 'Active' || session.endedAtUtc !== null || !isCycleDay(session)) {
        return null;
    }
    const days = buildFastingCycle(session);
    const eating = session.occurrenceKind === 'EatDay';
    const phase = days.find(day => day.eating !== eating);
    const index = days.findIndex(day => day.current);
    const current = days[index];
    const next = days[index + 1];
    return phase === undefined || current === undefined
        ? null
        : {
              currentDay: current.day,
              eating,
              phaseDay: phase.day,
              nextDay: next?.eating === eating ? next.day : null,
              total: days.length,
          };
}

// The existing API advances within the phase via postpone, and changes phase via skip.
// Only the server decides the outcome at the actual transition instant.
export function cycleAdvance(session: FastingSession | null, now: Date, changePhase = false): Advance | null {
    const targets = cycleTargets(session);
    if (targets === null || session === null) {
        return null;
    }
    const { eating, phaseDay, nextDay, total } = targets;
    const day = changePhase ? phaseDay : (nextDay ?? phaseDay);
    const samePhase = day !== phaseDay;
    const elapsed = calculateFastingElapsedMs(session, now);
    const reached = elapsed >= session.plannedDurationHours * MS_PER_HOUR;
    const duringBreak = eating && elapsed < HOURS_PER_DAY * MS_PER_HOUR;
    const { titleKey, earlyMessage, actionKey } = confirmationKeys(samePhase, eating);
    const completedMessage = duringBreak ? 'FASTING.PHASES.ADVANCE_EARLY' : 'FASTING.PHASES.ADVANCE';
    const messageKey = reached ? completedMessage : earlyMessage;
    return { samePhase, day, total, titleKey, messageKey, actionKey };
}

function confirmationKeys(samePhase: boolean, eating: boolean): { titleKey: string; earlyMessage: string; actionKey: string } {
    if (samePhase) {
        return {
            titleKey: eating ? 'FASTING.SKIP_EATING_DAY_CONFIRM_TITLE' : 'FASTING.SKIP_FAST_DAY_CONFIRM_TITLE',
            earlyMessage: eating ? 'FASTING.SKIP_EATING_DAY_CONFIRM_MESSAGE' : 'FASTING.SKIP_FAST_DAY_CONFIRM_MESSAGE',
            actionKey: 'FASTING.SKIP_DAY',
        };
    }
    return {
        titleKey: eating ? 'FASTING.START_FAST_NOW_CONFIRM_TITLE' : 'FASTING.SKIP_FASTING_PERIOD_CONFIRM_TITLE',
        earlyMessage: eating ? 'FASTING.START_FAST_NOW_CONFIRM_MESSAGE' : 'FASTING.SKIP_FASTING_PERIOD_CONFIRM_MESSAGE',
        actionKey: eating ? 'FASTING.START_FAST_NOW' : 'FASTING.SKIP_FASTING_PERIOD',
    };
}
