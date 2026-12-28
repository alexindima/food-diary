import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FrontendObservabilityService } from '../../../services/frontend-observability.service';
import { UserService } from '../../../shared/api/user.service';
import { DEVELOPMENT_SCREENS, type DevelopmentScreen } from '../../../shared/development/development-tools';
import type { FastingSession } from '../../../shared/models/fasting.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { FastingService } from '../api/fasting.service';
import { FastingFacade } from './fasting.facade';
import { connectFastingDevelopmentSetup, hasFastingDevelopmentDraft, readFastingDevelopmentContext } from './fasting-development';
import { DEFAULT_FASTING_PLAN, type FastingPlanSelection } from './fasting-plan';

let facade: FastingFacade;
const draft = signal<FastingPlanSelection>(DEFAULT_FASTING_PLAN);
function connectSetup(): void {
    const baseline = draft();
    connectFastingDevelopmentSetup({
        draft,
        canEdit: computed(() => !facade.isStarting()),
        preview: value => {
            draft.set(value);
        },
        reset: () => {
            draft.set(baseline);
        },
    });
}
let screen: DevelopmentScreen;
const start = vi.fn();
beforeEach(() => {
    start.mockReset();
    TestBed.configureTestingModule({
        providers: [
            FastingFacade,
            { provide: FastingService, useValue: { start } },
            { provide: FrontendObservabilityService, useValue: {} },
            { provide: UserService, useValue: { user: (): null => null } },
            { provide: TranslateService, useValue: {} },
            { provide: FdUiToastService, useValue: {} },
            {
                provide: DEVELOPMENT_SCREENS,
                useValue: {
                    attach: (value: DevelopmentScreen) => {
                        screen = value;
                        return (): void => {};
                    },
                },
            },
        ],
    });
    facade = TestBed.inject(FastingFacade);
    draft.set(DEFAULT_FASTING_PLAN);
    TestBed.runInInjectionContext(() => {
        connectSetup();
    });
});

describe('unsaved fasting preparation', () => {
    it('prepares cyclic 1:2 using owner selections and restores the previous setup without starting', () => {
        const baseline = screen.read();
        screen.fillDraft?.({ mode: 'cyclic', fastHours: 16, fastDays: 1, eatDays: 2 });
        expect(draft()).toMatchObject({ mode: 'cyclic', fastDays: 1, eatDays: 2, eatWindowHours: 8 });
        expect(facade.selectedMode()).toBe('intermittent');
        expect(screen.isDirty?.()).toBe(true);
        expect(start).not.toHaveBeenCalled();
        screen.clearDraft?.();
        expect(screen.read()).toEqual(baseline);
        expect(screen.isDirty?.()).toBe(false);
    });
    it.each([
        { mode: 'cyclic', fastHours: 16, fastDays: 1 },
        { mode: 'cyclic', fastHours: 16, fastDays: 1, eatDays: 0 },
        { mode: 'cyclic', fastHours: 16.5, fastDays: 1, eatDays: 2 },
        { mode: 'extended', fastHours: 169 },
        { mode: 'extended', fastHours: 48, eatDays: 2 },
        { mode: 'intermittent', fastHours: 24 },
    ])('rejects invalid setup atomically: %j', invalidDraft => {
        const baseline = screen.read();
        expect(() => screen.fillDraft?.(invalidDraft)).toThrow();
        expect(screen.read()).toEqual(baseline);
        expect(start).not.toHaveBeenCalled();
    });
    it('refuses preparation while the ordinary start request is in flight', () => {
        facade.isStarting.set(true);
        expect(() => screen.fillDraft?.({ mode: 'extended', fastHours: 48 })).toThrow('idle');
        expect(start).not.toHaveBeenCalled();
    });

    it('restores a custom cyclic setup after previewing a suggested preset', () => {
        const customFastDays = 2;
        const customEatDays = 3;
        draft.set({ ...DEFAULT_FASTING_PLAN, mode: 'cyclic', fastDays: customFastDays, eatDays: customEatDays });
        TestBed.runInInjectionContext(() => {
            connectSetup();
        });
        const baseline = screen.read();
        expect(baseline).toMatchObject({ mode: 'cyclic', fastDays: customFastDays, eatDays: customEatDays, customPreset: true });

        screen.fillDraft?.({ mode: 'cyclic', fastHours: 16, fastDays: 1, eatDays: 1 });
        expect(screen.read()).toMatchObject({ fastDays: 1, eatDays: 1, customPreset: false });
        expect(screen.isDirty?.()).toBe(true);
        screen.clearDraft?.();

        expect(screen.read()).toEqual(baseline);
        expect(screen.isDirty?.()).toBe(false);
        expect(start).not.toHaveBeenCalled();
    });
});

describe('active fasting development state', () => {
    it.each([
        { label: 'no saved ratings', checkIn: { hungerLevel: null, energyLevel: null, moodLevel: null, checkInNotes: null } },
        { label: 'saved ratings and notes', checkIn: { hungerLevel: 4, energyLevel: 2, moodLevel: 3, checkInNotes: 'Saved check-in' } },
    ])('compares check-in edits with the active session baseline for $label', ({ checkIn }) => {
        setActiveSessionWithPrivateDetails(facade, { ...checkIn, symptoms: [] });
        facade.resetCheckInDraft();
        expect(hasFastingDevelopmentDraft(facade)).toBe(false);

        facade.setCheckInNotes('Pending check-in');
        expect(hasFastingDevelopmentDraft(facade)).toBe(true);
        facade.resetCheckInDraft();

        expect(facade.checkInNotes()).toBe(checkIn.checkInNotes ?? '');
        expect(hasFastingDevelopmentDraft(facade)).toBe(false);
    });
    it('publishes active phase and duration while omitting private notes and symptoms', () => {
        setActiveSessionWithPrivateDetails(facade);
        const context = readFastingDevelopmentContext(facade);
        expect(context).toMatchObject({
            active: true,
            session: { occurrenceKind: 'EatDay', cyclicPhaseDayNumber: 1, cyclicPhaseDayTotal: 2, plannedDurationHours: 24 },
        });
        expect(JSON.stringify(context)).not.toContain('private-');
    });
});

function setActiveSessionWithPrivateDetails(owner: FastingFacade, overrides: Partial<FastingSession> = {}): void {
    owner.currentSession.set({
        id: entityId<'fasting-session'>('session-1'),
        startedAtUtc: utcInstant('2026-10-18T12:00:00Z'),
        endedAtUtc: null,
        initialPlannedDurationHours: 24,
        addedDurationHours: 0,
        durationRevision: 0,
        plannedDurationHours: 24,
        protocol: 'Cyclic',
        planType: 'Cyclic',
        occurrenceKind: 'EatDay',
        cyclicFastDays: 1,
        cyclicEatDays: 2,
        cyclicEatDayFastHours: 16,
        cyclicEatDayEatingWindowHours: 8,
        cyclicPhaseDayNumber: 1,
        cyclicPhaseDayTotal: 2,
        isCompleted: false,
        status: 'Active',
        notes: 'private-notes',
        checkInAtUtc: null,
        hungerLevel: null,
        energyLevel: null,
        moodLevel: null,
        symptoms: ['private-symptom'],
        checkInNotes: 'private-check-in',
        checkIns: [],
        ...overrides,
    });
}
