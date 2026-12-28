import type { Signal } from '@angular/core';

import { devEnum, devNumber, devRecord } from '../../../shared/development/development-input';
import { connectDevelopmentScreen, DevelopmentToolError } from '../../../shared/development/development-tools';
import {
    DEFAULT_CHECK_IN_LEVEL,
    MAX_CYCLIC_DAYS,
    MAX_FASTING_HOURS,
    MAX_INTERMITTENT_FAST_HOURS,
} from '../../../shared/lib/fasting.constants';
import { HOURS_PER_DAY } from '../../../shared/lib/time.constants';
import { CYCLIC_PRESETS } from '../../../shared/models/fasting.data';
import { extendedFastingHours, fastingCycleDays, fastingDailyWindow } from '../models/fasting-start-intent';
import type { FastingFacade } from './fasting.facade';
import { type FastingPlanSelection, planProtocol } from './fasting-plan';

export function hasFastingDevelopmentDraft(facade: FastingFacade): boolean {
    const session = facade.currentSession();
    const baseline =
        session === null
            ? { hunger: DEFAULT_CHECK_IN_LEVEL, energy: DEFAULT_CHECK_IN_LEVEL, mood: DEFAULT_CHECK_IN_LEVEL, symptoms: [], notes: '' }
            : {
                  hunger: session.hungerLevel ?? DEFAULT_CHECK_IN_LEVEL,
                  energy: session.energyLevel ?? DEFAULT_CHECK_IN_LEVEL,
                  mood: session.moodLevel ?? DEFAULT_CHECK_IN_LEVEL,
                  symptoms: session.symptoms,
                  notes: session.checkInNotes ?? '',
              };
    return (
        JSON.stringify(baseline) !==
        JSON.stringify({
            hunger: facade.hungerLevel(),
            energy: facade.energyLevel(),
            mood: facade.moodLevel(),
            symptoms: facade.selectedSymptoms(),
            notes: facade.checkInNotes(),
        })
    );
}

type FastingSetupDraft =
    | { mode: 'intermittent'; hours: number }
    | { mode: 'extended'; hours: number }
    | { mode: 'cyclic'; hours: number; fastDays: number; eatDays: number };

function readSetup(input: unknown): FastingSetupDraft {
    const value = devRecord(input, ['mode', 'fastHours', 'fastDays', 'eatDays']);
    const mode = devEnum(value['mode'], ['intermittent', 'extended', 'cyclic']);
    const hours = devNumber(value['fastHours'], 1, mode === 'extended' ? MAX_FASTING_HOURS : MAX_INTERMITTENT_FAST_HOURS);
    if (mode === 'cyclic') {
        const fastDays = fastingCycleDays(devNumber(value['fastDays'], 1, MAX_CYCLIC_DAYS));
        const eatDays = fastingCycleDays(devNumber(value['eatDays'], 1, MAX_CYCLIC_DAYS));
        fastingDailyWindow(hours);
        return { mode, hours, fastDays, eatDays };
    }
    if (value['fastDays'] !== undefined || value['eatDays'] !== undefined) {
        throw new DevelopmentToolError('Cycle days apply only to cyclic setup.');
    }
    if (mode === 'extended') {
        extendedFastingHours(hours);
    } else {
        fastingDailyWindow(hours);
    }
    return { mode, hours };
}

export function readFastingDevelopmentContext(facade: FastingFacade): unknown {
    const session = facade.currentSession();
    return {
        loading: facade.isLoading(),
        active: facade.isActive(),
        session:
            session === null
                ? null
                : {
                      id: session.id,
                      status: session.status,
                      protocol: session.protocol,
                      planType: session.planType,
                      occurrenceKind: session.occurrenceKind,
                      startedAtUtc: session.startedAtUtc,
                      endedAtUtc: session.endedAtUtc,
                      plannedDurationHours: session.plannedDurationHours,
                      initialPlannedDurationHours: session.initialPlannedDurationHours,
                      addedDurationHours: session.addedDurationHours,
                      cyclicFastDays: session.cyclicFastDays,
                      cyclicEatDays: session.cyclicEatDays,
                      cyclicEatDayFastHours: session.cyclicEatDayFastHours,
                      cyclicEatDayEatingWindowHours: session.cyclicEatDayEatingWindowHours,
                      cyclicPhaseDayNumber: session.cyclicPhaseDayNumber,
                      cyclicPhaseDayTotal: session.cyclicPhaseDayTotal,
                  },
    };
}

type FastingSetupOwner = {
    draft: Signal<FastingPlanSelection>;
    canEdit: Signal<boolean>;
    preview: (plan: FastingPlanSelection) => void;
    reset: () => void;
};

export function connectFastingDevelopmentSetup(owner: FastingSetupOwner): void {
    const baseline = owner.draft();
    const selections = (): Record<string, unknown> => {
        const plan = owner.draft();
        const eatDayFastHours = HOURS_PER_DAY - plan.eatWindowHours;
        return {
            mode: plan.mode,
            protocol: planProtocol(plan),
            hours: plan.extendedHours,
            intermittentFastHours: plan.intermittentHours,
            fastDays: plan.fastDays,
            eatDays: plan.eatDays,
            eatDayProtocol: planProtocol({ ...plan, mode: 'intermittent', intermittentHours: eatDayFastHours }),
            eatDayFastHours,
            customPreset: !CYCLIC_PRESETS.some(preset => preset.fastDays === plan.fastDays && preset.eatDays === plan.eatDays),
            saved: false,
        };
    };
    const requireReady = (): void => {
        if (!owner.canEdit()) {
            throw new DevelopmentToolError('An idle fasting setup is required.');
        }
    };
    connectDevelopmentScreen({
        kind: 'fasting-setup',
        read: selections,
        isDirty: () => JSON.stringify(owner.draft()) !== JSON.stringify(baseline),
        draftSchema: {
            type: 'object',
            additionalProperties: false,
            required: ['mode', 'fastHours'],
            properties: {
                mode: { enum: ['intermittent', 'extended', 'cyclic'] },
                fastHours: { type: 'integer', minimum: 1, maximum: MAX_FASTING_HOURS },
                fastDays: { type: 'integer', minimum: 1, maximum: MAX_CYCLIC_DAYS },
                eatDays: { type: 'integer', minimum: 1, maximum: MAX_CYCLIC_DAYS },
            },
        },
        fillDraft: input => {
            requireReady();
            const setup = readSetup(input);
            const plan = owner.draft();
            const { mode, hours } = setup;
            switch (setup.mode) {
                case 'intermittent': {
                    owner.preview({ ...plan, mode, intermittentHours: hours });
                    break;
                }
                case 'extended': {
                    owner.preview({ ...plan, mode, extendedHours: hours });
                    break;
                }
                case 'cyclic': {
                    owner.preview({
                        ...plan,
                        mode,
                        fastDays: setup.fastDays,
                        eatDays: setup.eatDays,
                        eatWindowHours: HOURS_PER_DAY - hours,
                    });
                    break;
                }
            }
        },
        clearDraft: () => {
            requireReady();
            owner.reset();
        },
    });
}
