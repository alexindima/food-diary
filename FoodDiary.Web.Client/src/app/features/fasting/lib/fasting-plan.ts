import {
    DEFAULT_CYCLIC_EAT_DAYS,
    DEFAULT_CYCLIC_EAT_WINDOW_HOURS,
    DEFAULT_CYCLIC_FAST_DAYS,
    DEFAULT_INTERMITTENT_FAST_HOURS,
    MAX_CYCLIC_DAYS,
    MAX_FASTING_HOURS,
    MAX_INTERMITTENT_FAST_HOURS,
} from '../../../shared/lib/fasting.constants';
import { HOURS_PER_DAY } from '../../../shared/lib/time.constants';
import { isRecord } from '../../../shared/lib/unknown-value.utils';
import { FASTING_PROTOCOLS, type FastingMode, type FastingProtocol, type FastingSession } from '../../../shared/models/fasting.data';

export type FastingPlanSelection = Readonly<{
    mode: FastingMode;
    intermittentHours: number;
    extendedHours: number;
    fastDays: number;
    eatDays: number;
    eatWindowHours: number;
}>;

export const DEFAULT_FASTING_PLAN: FastingPlanSelection = {
    mode: 'intermittent',
    intermittentHours: DEFAULT_INTERMITTENT_FAST_HOURS,
    extendedHours: HOURS_PER_DAY,
    fastDays: 1,
    eatDays: 2,
    eatWindowHours: DEFAULT_CYCLIC_EAT_WINDOW_HOURS,
};

function inRange(value: unknown, max: number): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= max;
}

export function isFastingPlan(plan: unknown): plan is FastingPlanSelection {
    return (
        isRecord(plan) &&
        (plan['mode'] === 'intermittent' || plan['mode'] === 'extended' || plan['mode'] === 'cyclic') &&
        inRange(plan['intermittentHours'], MAX_INTERMITTENT_FAST_HOURS) &&
        inRange(plan['extendedHours'], MAX_FASTING_HOURS) &&
        inRange(plan['fastDays'], MAX_CYCLIC_DAYS) &&
        inRange(plan['eatDays'], MAX_CYCLIC_DAYS) &&
        inRange(plan['eatWindowHours'], MAX_INTERMITTENT_FAST_HOURS)
    );
}

export function planFromSession(session: FastingSession, previous = DEFAULT_FASTING_PLAN): FastingPlanSelection {
    const hours = session.initialPlannedDurationHours;
    switch (session.planType) {
        case 'Cyclic': {
            return {
                ...previous,
                mode: 'cyclic',
                fastDays: session.cyclicFastDays ?? DEFAULT_CYCLIC_FAST_DAYS,
                eatDays: session.cyclicEatDays ?? DEFAULT_CYCLIC_EAT_DAYS,
                eatWindowHours:
                    session.cyclicEatDayEatingWindowHours ??
                    HOURS_PER_DAY - (session.cyclicEatDayFastHours ?? DEFAULT_INTERMITTENT_FAST_HOURS),
            };
        }
        case 'Extended': {
            return { ...previous, mode: 'extended', extendedHours: hours };
        }
        case 'Intermittent': {
            return { ...previous, mode: 'intermittent', intermittentHours: hours };
        }
    }
}

export function planProtocol(plan: FastingPlanSelection): FastingProtocol {
    const hours = plan.mode === 'extended' ? plan.extendedHours : plan.intermittentHours;
    return (
        FASTING_PROTOCOLS.find(item => item.category === plan.mode && item.hours === hours)?.value ??
        (plan.mode === 'extended' ? 'Custom' : 'CustomIntermittent')
    );
}
