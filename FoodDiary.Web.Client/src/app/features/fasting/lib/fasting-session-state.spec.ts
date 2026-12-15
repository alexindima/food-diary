import { describe, expect, it } from 'vitest';

import { MS_PER_HOUR } from '../../../shared/lib/time.constants';
import type { FastingSession } from '../../../shared/models/fasting.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import {
    calculateFastingElapsedMs,
    calculateFastingProgressPercent,
    calculateMaxReducibleFastingHours,
    getFastingSessionDurationHours,
} from './fasting-session-state';

const HOURS_2 = 2;
const HOURS_4 = 4;
const HOURS_12 = 12;
const HOURS_16 = 16;
const HOURS_20 = 20;
const PROGRESS_25 = 25;
const PROGRESS_FULL = 100;
const ROUNDED_HOURS_2_3 = 2.3;

describe('fasting session state', () => {
    it('calculates active and completed elapsed time and clamps invalid ranges', () => {
        const session = createSession();
        const completed: FastingSession = {
            ...session,
            endedAtUtc: utcInstant('2026-04-12T08:00:00Z'),
            isCompleted: true,
            status: 'Completed',
        };

        expect(calculateFastingElapsedMs(session, new Date('2026-04-12T10:00:00Z'))).toBe(HOURS_4 * MS_PER_HOUR);
        expect(calculateFastingElapsedMs(session)).toBe(0);
        expect(calculateFastingElapsedMs(completed, new Date('2026-04-12T12:00:00Z'))).toBe(HOURS_2 * MS_PER_HOUR);
        expect(calculateFastingElapsedMs(completed)).toBe(HOURS_2 * MS_PER_HOUR);
        expect(calculateFastingElapsedMs({ ...session, startedAtUtc: utcInstant('invalid') }, new Date())).toBe(0);
        expect(calculateFastingElapsedMs(null, new Date())).toBe(0);
    });

    it('calculates bounded progress', () => {
        expect(calculateFastingProgressPercent(HOURS_4 * MS_PER_HOUR, HOURS_16 * MS_PER_HOUR)).toBe(PROGRESS_25);
        expect(calculateFastingProgressPercent(HOURS_20 * MS_PER_HOUR, HOURS_16 * MS_PER_HOUR)).toBe(PROGRESS_FULL);
        expect(calculateFastingProgressPercent(HOURS_4 * MS_PER_HOUR, 0)).toBe(0);
    });

    it('limits reduction by remaining time and minimum duration', () => {
        const session = createSession();

        expect(calculateMaxReducibleFastingHours(session, HOURS_4 * MS_PER_HOUR, HOURS_16 * MS_PER_HOUR)).toBe(HOURS_12);
        expect(calculateMaxReducibleFastingHours(session, HOURS_20 * MS_PER_HOUR, HOURS_16 * MS_PER_HOUR)).toBe(0);
        expect(calculateMaxReducibleFastingHours({ ...session, endedAtUtc: session.startedAtUtc }, 0, 0)).toBe(0);
        expect(calculateMaxReducibleFastingHours(null, 0, 0)).toBe(0);
    });

    it('reports rounded completed duration and rejects active or invalid sessions', () => {
        expect(getFastingSessionDurationHours({ ...createSession(), endedAtUtc: utcInstant('2026-04-12T08:15:00Z') })).toBe(
            ROUNDED_HOURS_2_3,
        );
        expect(getFastingSessionDurationHours(createSession())).toBe(0);
        expect(getFastingSessionDurationHours({ ...createSession(), endedAtUtc: utcInstant('invalid') })).toBe(0);
    });
});

function createSession(): FastingSession {
    return {
        id: entityId<'fasting-session'>('session-1'),
        startedAtUtc: utcInstant('2026-04-12T06:00:00Z'),
        endedAtUtc: null,
        initialPlannedDurationHours: HOURS_16,
        addedDurationHours: 0,
        durationRevision: 0,
        plannedDurationHours: HOURS_16,
        protocol: 'Fast16Eat8',
        planType: 'Intermittent',
        occurrenceKind: 'FastingWindow',
        cyclicFastDays: null,
        cyclicEatDays: null,
        cyclicEatDayFastHours: null,
        cyclicEatDayEatingWindowHours: null,
        cyclicPhaseDayNumber: null,
        cyclicPhaseDayTotal: null,
        isCompleted: false,
        status: 'Active',
        notes: null,
        checkInAtUtc: null,
        hungerLevel: null,
        energyLevel: null,
        moodLevel: null,
        symptoms: [],
        checkInNotes: null,
        checkIns: [],
    };
}
