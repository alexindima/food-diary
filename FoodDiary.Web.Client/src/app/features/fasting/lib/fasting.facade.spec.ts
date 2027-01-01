import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastRef, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../testing/async-testing';
import { FrontendObservabilityService } from '../../../services/frontend-observability.service';
import { UserService } from '../../../shared/api/user.service';
import type { FastingMessage, FastingOverview, FastingSession } from '../../../shared/models/fasting.data';
import type { PageOf } from '../../../shared/models/page-of.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { FastingService } from '../api/fasting.service';
import { FastingFacade } from './fasting.facade';
import { DEFAULT_FASTING_PLAN } from './fasting-plan';

const FRACTIONAL_DRAFT_DURATION = 1.5;
const OUT_OF_RANGE_DURATION = 100;
const MAX_INTERVAL_HOURS = 23;
const EATING_DAYS = 3;
const LONGER_INTERVAL_HOURS = 18;
const EXCESS_INTERVAL_HOURS = 50;
const MINUTES_PER_HOUR = 60;
const TIMER_TICK_MS = 1000;
const INITIAL_PROGRESS_PERCENT = 12.5;

const DEFAULT_FASTING_HOURS = 16;
const DEFAULT_EXTEND_HOURS = 24;
const CUSTOM_REDUCE_HOURS = 8;
const CUSTOM_EXTENDED_HOURS = 48;
const CUSTOM_RESTORED_HOURS = 72;
const REDUCED_PLANNED_HOURS = 28;
const REMINDER_HOURS = 12;
const FOLLOW_UP_REMINDER_HOURS = 20;
const HISTORY_PAGE = 2;
const HISTORY_TOTAL_ITEMS = 11;
const COMPLETION_RATE = 50;
const CHECK_IN_RATE = 25;
const HUNGER_LEVEL = 2;
const ENERGY_LEVEL = 4;
const MOOD_LEVEL = 4;
const EXTENDED_PROTOCOL_HOURS = 36;

let facade: FastingFacade;
let fastingService: FastingServiceMock;
let frontendObservability: { recordFastingLifecycleEvent: ReturnType<typeof vi.fn> };
let userService: { user: ReturnType<typeof vi.fn> };
let activeSession: FastingSession;
let baseOverview: FastingOverview;
let toastService: { error: ReturnType<typeof vi.fn> };

describe('FastingFacade request failures', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);

    it('reports a failed check-in and preserves the draft for retry', () => {
        facade.currentSession.set(activeSession);
        facade.setCheckInNotes('Keep my draft');
        const savedVersion = facade.checkInSavedVersion();
        fastingService.updateCheckIn.mockReturnValueOnce(throwError(() => new Error('offline')));

        facade.saveCheckIn();

        expect(facade.checkInError()).toBe('FASTING.REQUEST_ERROR');
        expect(facade.checkInNotes()).toBe('Keep my draft');
        expect(facade.isSavingCheckIn()).toBe(false);
        expect(facade.checkInSavedVersion()).toBe(savedVersion);
        fastingService.updateCheckIn.mockReturnValueOnce(of(activeSession));

        facade.saveCheckIn();

        expect(fastingService.updateCheckIn).toHaveBeenCalledTimes(2);
        expect(facade.checkInSavedVersion()).toBeGreaterThan(savedVersion);
        expect(facade.checkInError()).toBeNull();
    });

    it('reports a failed start without creating an active session', () => {
        fastingService.start.mockReturnValueOnce(throwError(() => new Error('offline')));

        facade.startFasting();

        expect(toastService.error).toHaveBeenCalledWith('FASTING.REQUEST_ERROR');
        expect(facade.currentSession()).toBeNull();
        expect(facade.isStarting()).toBe(false);
        expect(facade.requestError()).toBe('FASTING.REQUEST_ERROR');
    });
});
describe('FastingFacade start conflicts', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);

    it('reports an invalid backdated time separately from an overlap', () => {
        fastingService.start.mockReturnValueOnce(throwError(() => ({ error: { error: 'Fasting.InvalidStartTime' } })));
        facade.startFasting(new Date('2026-04-12T09:00:00Z'));
        expect(facade.requestError()).toBe('FASTING.PLAN.INVALID_TIME');
        expect(facade.currentSession()).toBeNull();
        expect(facade.isStarting()).toBe(false);
    });
    it('reloads an active fast after another tab started it', () => {
        fastingService.start.mockReturnValueOnce(throwError(() => ({ error: { error: 'Fasting.AlreadyActive' } })));
        fastingService.getOverview.mockReturnValueOnce(of({ ...baseOverview, currentSession: activeSession }));
        facade.startFasting();
        TestBed.tick();
        expect(facade.currentSession()?.id).toBe(activeSession.id);
        expect(toastService.error).toHaveBeenCalledWith('FASTING.SESSION_CHANGED');
    });

    it('retains the chosen start on overlap and shows the specific reason', () => {
        const start = new Date('2026-04-12T09:00:00Z');
        fastingService.start.mockReturnValueOnce(throwError(() => ({ error: { error: 'Fasting.StartTimeOverlap' } })));
        facade.startFasting(start);
        expect(fastingService.start).toHaveBeenCalledWith(expect.anything(), start);
        expect(toastService.error).toHaveBeenCalledWith('FASTING.PLAN.OVERLAP');
    });

    it('does not start a fast when loading the current overview failed', () => {
        fastingService.getOverview.mockReturnValueOnce(throwError(() => new Error('offline')));
        fastingService.start.mockReturnValueOnce(of(activeSession));
        facade.initialize();
        TestBed.tick();

        facade.startFasting();

        expect(fastingService.start).not.toHaveBeenCalled();
    });

    it('disables stale session controls and retries only the overview when the reload after a conflict fails', async () => {
        const reload = new Subject<FastingOverview>();
        const updated = { ...activeSession, durationRevision: activeSession.durationRevision + 1 };
        facade.currentSession.set(activeSession);
        fastingService.extend.mockReturnValueOnce(
            throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict, error: { error: 'Fasting.SessionChanged' } })),
        );
        fastingService.getOverview.mockReturnValueOnce(reload).mockReturnValueOnce(of({ ...baseOverview, currentSession: updated }));

        facade.extendByHours(CUSTOM_REDUCE_HOURS);
        TestBed.tick();
        expect(facade.isLoading()).toBe(true);
        expect(facade.isActive()).toBe(false);
        expect(facade.hasOverview()).toBe(false);

        reload.error(new Error('offline'));
        await waitForAsyncTasksAsync();
        expect(facade.overviewLoadError()).toBe(true);
        expect(facade.isLoading()).toBe(false);
        facade.extendByHours(CUSTOM_REDUCE_HOURS);

        facade.initialize();
        TestBed.tick();
        expect(facade.overviewLoadError()).toBe(false);
        expect(facade.currentSession()).toEqual(updated);
        expect(facade.hasOverview()).toBe(true);
        expect(fastingService.getOverview).toHaveBeenCalledTimes(2);
        expect(fastingService.extend).toHaveBeenCalledOnce();
    });

    it('reports an incompatible draft mode without emitting a malformed request', () => {
        facade.selectMode('intermittent');
        facade.selectProtocol('Fast36');
        facade.startFasting();
        expect(fastingService.start).not.toHaveBeenCalled();
        expect(facade.currentSession()).toBeNull();
        expect(facade.isStarting()).toBe(false);
        expect(facade.requestError()).toBe('FASTING.REQUEST_ERROR');
        expect(toastService.error).toHaveBeenCalledWith('FASTING.REQUEST_ERROR');
    });
});

describe('FastingFacade bootstrap request ownership', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);

    it('ignores the previous bootstrap response before starting its replacement', () => {
        const previous = new Subject<FastingOverview>();
        fastingService.getOverview.mockReturnValueOnce(previous);
        facade.initialize();
        TestBed.tick();
        expect(previous.observed).toBe(true);

        facade.initialize();
        previous.next({ ...baseOverview, currentSession: activeSession });
        expect(facade.currentSession()).toBeNull();

        TestBed.tick();
        expect(previous.observed).toBe(false);
        expect(facade.currentSession()).toBe(baseOverview.currentSession);
    });

    it('keeps the latest cyclic update when the previous overview arrives before cancellation runs', () => {
        facade.currentSession.set(activeSession);
        const previous = new Subject<FastingOverview>();
        const current = { ...activeSession, id: entityId<'fasting-session'>('latest-cycle-session') };
        fastingService.skipCyclicDay.mockReturnValueOnce(of(activeSession)).mockReturnValueOnce(of(current));
        fastingService.getOverviewStrict
            .mockReturnValueOnce(previous)
            .mockReturnValueOnce(of({ ...baseOverview, currentSession: current }));

        facade.skipCyclicDay();
        TestBed.tick();
        expect(previous.observed).toBe(true);
        facade.skipCyclicDay();
        previous.next({ ...baseOverview, currentSession: activeSession });
        expect(facade.currentSession()).toEqual(current);

        TestBed.tick();
        expect(previous.observed).toBe(false);
        expect(facade.currentSession()).toEqual(current);
    });
});

describe('FastingFacade overview history', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);

    it('initializes from overview bootstrap', () => {
        const overview: FastingOverview = {
            ...baseOverview,
            currentSession: activeSession,
            history: {
                data: [activeSession],
                page: 1,
                limit: 10,
                totalPages: HISTORY_PAGE,
                totalItems: HISTORY_TOTAL_ITEMS,
            },
        };
        fastingService.getOverview.mockReturnValueOnce(of(overview));

        facade.initialize();
        TestBed.tick();

        expect(fastingService.getOverview).toHaveBeenCalledTimes(1);
        expect(facade.currentSession()).toEqual(activeSession);
        expect(facade.history()).toEqual([activeSession]);
        expect(facade.historyPage()).toBe(1);
        expect(facade.historyTotalPages()).toBe(2);
        expect(facade.isLoading()).toBe(false);
    });

    it('loads more history and appends next page', () => {
        fastingService.getOverview.mockReturnValueOnce(
            of({
                ...baseOverview,
                history: {
                    data: [activeSession],
                    page: 1,
                    limit: 10,
                    totalPages: 2,
                    totalItems: 11,
                },
            }),
        );
        const olderSession = {
            ...activeSession,
            id: entityId<'fasting-session'>('session-2'),
            startedAtUtc: utcInstant('2026-04-11T06:00:00Z'),
        };
        fastingService.getHistory.mockReturnValueOnce(
            of({
                data: [olderSession],
                page: HISTORY_PAGE,
                limit: 10,
                totalPages: HISTORY_PAGE,
                totalItems: HISTORY_TOTAL_ITEMS,
            }),
        );

        facade.initialize();
        TestBed.tick();
        facade.loadMoreHistory();
        TestBed.tick();

        expect(fastingService.getHistory).toHaveBeenCalledWith({ page: HISTORY_PAGE, limit: 10 });
        expect(facade.history()).toEqual([activeSession, olderSession]);
        expect(facade.historyPage()).toBe(HISTORY_PAGE);
    });
});

describe('FastingFacade history recovery', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);

    it('preserves loaded rows and paging on failure, then retries the same page without duplicate requests', async () => {
        facade.history.set([activeSession]);
        facade.historyTotalPages.set(HISTORY_PAGE);
        const pending = new Subject<PageOf<FastingSession>>();
        fastingService.getHistory.mockReturnValueOnce(pending);
        facade.loadMoreHistory();
        facade.loadMoreHistory();
        TestBed.tick();
        expect(fastingService.getHistory).toHaveBeenCalledOnce();
        expect(facade.isLoadingMoreHistory()).toBe(true);

        pending.error(new Error('Unavailable'));
        await waitForAsyncTasksAsync();
        expect(facade.historyError()).toBe('FASTING.REQUEST_ERROR');
        expect(facade.isLoadingMoreHistory()).toBe(false);
        expect(facade.history()).toEqual([activeSession]);
        expect(facade.historyPage()).toBe(1);
        expect(facade.historyTotalPages()).toBe(HISTORY_PAGE);

        const older = { ...activeSession, id: entityId<'fasting-session'>('older-session') };
        fastingService.getHistory.mockReturnValueOnce(
            of({
                data: [older],
                page: HISTORY_PAGE,
                limit: 10,
                totalPages: HISTORY_PAGE,
                totalItems: HISTORY_TOTAL_ITEMS,
            }),
        );
        facade.loadMoreHistory();
        TestBed.tick();
        expect(fastingService.getHistory).toHaveBeenLastCalledWith(expect.objectContaining({ page: HISTORY_PAGE }));
        expect(facade.history()).toEqual([activeSession, older]);
        expect(facade.historyPage()).toBe(HISTORY_PAGE);
        expect(facade.historyError()).toBeNull();
        facade.loadMoreHistory();
        TestBed.tick();
        expect(fastingService.getHistory).toHaveBeenCalledTimes(HISTORY_PAGE);
    });
});

describe('FastingFacade check-ins', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);

    it('saves check-in, increments version, and refreshes overview', () => {
        facade.currentSession.set(activeSession);
        const updated = {
            ...activeSession,
            checkInAtUtc: utcInstant('2026-04-12T10:00:00Z'),
            hungerLevel: HUNGER_LEVEL,
            energyLevel: ENERGY_LEVEL,
            moodLevel: MOOD_LEVEL,
            symptoms: ['weakness'],
            checkInNotes: 'steady',
            checkIns: [
                {
                    id: 'checkin-1',
                    checkedInAtUtc: '2026-04-12T10:00:00Z',
                    hungerLevel: HUNGER_LEVEL,
                    energyLevel: ENERGY_LEVEL,
                    moodLevel: MOOD_LEVEL,
                    symptoms: ['weakness'],
                    notes: 'steady',
                },
            ],
        };
        fastingService.updateCheckIn.mockReturnValueOnce(of(updated));
        fastingService.getOverviewStrict.mockReturnValueOnce(of({ ...baseOverview, currentSession: updated }));

        facade.setHungerLevel(HUNGER_LEVEL);
        facade.setEnergyLevel(ENERGY_LEVEL);
        facade.setMoodLevel(MOOD_LEVEL);
        facade.toggleSymptom('weakness');
        facade.setCheckInNotes('steady');
        facade.saveCheckIn();

        expect(fastingService.updateCheckIn).toHaveBeenCalledWith(
            {
                hungerLevel: HUNGER_LEVEL,
                energyLevel: ENERGY_LEVEL,
                moodLevel: MOOD_LEVEL,
                symptoms: ['weakness'],
                checkInNotes: 'steady',
            },
            facade.currentSession()?.id,
            activeSession.checkIns.length,
        );
        TestBed.tick();
        expect(fastingService.getOverviewStrict).toHaveBeenCalledTimes(1);
        expect(facade.currentSession()?.checkInAtUtc).toBe('2026-04-12T10:00:00Z');
        expect(facade.checkInSavedVersion()).toBe(1);
        expect(frontendObservability.recordFastingLifecycleEvent).toHaveBeenCalledWith(
            'check-in.saved',
            expect.objectContaining({
                sessionId: 'session-1',
                hungerLevel: HUNGER_LEVEL,
                energyLevel: ENERGY_LEVEL,
                moodLevel: MOOD_LEVEL,
            }),
        );
    });
});

describe('FastingFacade check-in conflicts', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);

    it('keeps the draft and skips a request for a different check-in session', () => {
        facade.currentSession.set(activeSession);
        facade.setCheckInNotes('Keep this draft');

        facade.saveCheckIn(entityId<'fasting-session'>('previous-session'));

        expect(fastingService.updateCheckIn).not.toHaveBeenCalled();
        expect(facade.checkInError()).toBe('FASTING.SESSION_CHANGED');
        expect(facade.checkInNotes()).toBe('Keep this draft');
    });

    it('keeps the note and explains when the server rejects a replaced session', () => {
        facade.currentSession.set(activeSession);
        facade.setCheckInNotes('Synthetic note');
        fastingService.updateCheckIn.mockReturnValueOnce(
            throwError(
                () =>
                    new HttpErrorResponse({
                        status: HttpStatusCode.Conflict,
                        error: { error: 'Fasting.SessionChanged' },
                    }),
            ),
        );

        facade.saveCheckIn(activeSession.id);

        expect(facade.checkInError()).toBe('FASTING.SESSION_CHANGED');
        expect(facade.checkInNotes()).toBe('Synthetic note');
        expect(facade.checkInSavedVersion()).toBe(0);
        TestBed.tick();
        expect(fastingService.updateCheckIn).toHaveBeenCalledOnce();
        expect(fastingService.getOverview).toHaveBeenCalledOnce();
    });
});

describe('FastingFacade check-in refresh failures', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);

    it('keeps saved check-in visible when overview refresh fails', () => {
        facade.currentSession.set(activeSession);
        fastingService.updateCheckIn.mockReturnValueOnce(
            of({
                ...activeSession,
                checkInAtUtc: utcInstant('2026-04-12T10:00:00Z'),
                hungerLevel: HUNGER_LEVEL,
                energyLevel: ENERGY_LEVEL,
                moodLevel: MOOD_LEVEL,
                symptoms: ['weakness'],
                checkInNotes: 'steady',
            }),
        );
        fastingService.getOverviewStrict.mockReturnValueOnce(throwError(() => new Error('refresh failed')));

        facade.setHungerLevel(HUNGER_LEVEL);
        facade.setEnergyLevel(ENERGY_LEVEL);
        facade.setMoodLevel(MOOD_LEVEL);
        facade.toggleSymptom('weakness');
        facade.setCheckInNotes('steady');
        facade.saveCheckIn();

        expect(facade.currentSession()?.checkInAtUtc).toBe('2026-04-12T10:00:00Z');
        expect(facade.currentSession()?.symptoms).toEqual(['weakness']);
        expect(facade.checkInSavedVersion()).toBe(1);
    });
});

describe('FastingFacade stale session actions', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);

    it('does not send an end request when no session is active', () => {
        facade.currentSession.set(null);
        facade.endFasting(activeSession);
        expect(fastingService.end).not.toHaveBeenCalled();
    });

    it('ignores duration and cycle actions after the session ends', () => {
        const completed = { ...activeSession, endedAtUtc: utcInstant('2026-04-12T12:00:00Z'), isCompleted: true };
        facade.currentSession.set(completed);

        facade.reduceTargetByHours(CUSTOM_REDUCE_HOURS);
        facade.skipCyclicDay();
        facade.postponeCyclicDay();

        expect(fastingService.reduceTarget).not.toHaveBeenCalled();
        expect(fastingService.skipCyclicDay).not.toHaveBeenCalled();
        expect(fastingService.postponeCyclicDay).not.toHaveBeenCalled();
        expect(facade.currentSession()).toBe(completed);
    });

    it('requires a fresh confirmation when the duration changes while the dialog is open', () => {
        const updated = { ...activeSession, durationRevision: activeSession.durationRevision + 1 };
        facade.currentSession.set(updated);
        facade.endFasting(activeSession);
        expect(fastingService.end).not.toHaveBeenCalled();
        expect(facade.currentSession()).toEqual(updated);
    });
});

describe('FastingFacade session completion', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);

    it('refreshes the overview and explains why an end request for a replaced session failed', () => {
        facade.currentSession.set(activeSession);
        fastingService.end.mockReturnValueOnce(
            throwError(
                () =>
                    new HttpErrorResponse({
                        status: HttpStatusCode.Conflict,
                        error: { error: 'Fasting.SessionChanged' },
                    }),
            ),
        );
        fastingService.getOverview.mockReturnValueOnce(of(baseOverview));

        facade.endFasting(activeSession);
        TestBed.tick();

        expect(fastingService.end).toHaveBeenCalledExactlyOnceWith(activeSession);
        expect(toastService.error).toHaveBeenCalledWith('FASTING.SESSION_CHANGED');
        expect(fastingService.getOverview).toHaveBeenCalledOnce();
    });

    it('ends fasting and resets draft state when overview returns idle state', () => {
        facade.currentSession.set(activeSession);
        facade.selectMode('cyclic');
        facade.selectProtocol('Fast20Eat4');
        facade.setCustomHours(CUSTOM_EXTENDED_HOURS);
        fastingService.end.mockReturnValueOnce(
            of({
                ...activeSession,
                endedAtUtc: utcInstant('2026-04-12T12:00:00Z'),
                status: 'Completed',
                isCompleted: true,
            }),
        );
        fastingService.getOverviewStrict.mockReturnValueOnce(of(baseOverview));

        facade.endFasting(activeSession);

        expect(fastingService.end).toHaveBeenCalledTimes(1);
        TestBed.tick();
        expect(fastingService.getOverviewStrict).toHaveBeenCalledTimes(1);
        expect(facade.currentSession()).toBeNull();
        expect(facade.selectedMode()).toBe('intermittent');
        expect(facade.selectedProtocol()).toBe('Fast16Eat8');
        expect(facade.extendHours()).toBe(DEFAULT_EXTEND_HOURS);
    });

    it('keeps completed state when overview refresh fails after ending fasting', () => {
        facade.currentSession.set(activeSession);
        facade.history.set([activeSession]);
        facade.selectMode('cyclic');
        fastingService.end.mockReturnValueOnce(
            of({
                ...activeSession,
                endedAtUtc: utcInstant('2026-04-12T12:00:00Z'),
                status: 'Completed',
                isCompleted: true,
            }),
        );
        fastingService.getOverviewStrict.mockReturnValueOnce(throwError(() => new Error('refresh failed')));

        facade.endFasting(activeSession);
        TestBed.tick();

        expect(facade.currentSession()).toBeNull();
        expect(facade.history()).toEqual([expect.objectContaining({ id: activeSession.id, status: 'Completed' })]);
        expect(facade.selectedMode()).toBe('intermittent');
    });
});

describe('FastingFacade session start', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);

    it('reloads the current session after a retried start without showing the old receipt or accepting a queued click', () => {
        const start = new Subject<FastingSession | null>();
        const reload = new Subject<FastingOverview>();
        fastingService.start.mockReturnValueOnce(start);
        fastingService.getOverview.mockReturnValueOnce(reload);

        facade.startFasting();
        facade.startFasting();
        expect(fastingService.start).toHaveBeenCalledOnce();
        start.next(null);
        start.complete();
        TestBed.tick();
        expect(facade.currentSession()).toBeNull();
        expect(facade.isLoading()).toBe(true);
        expect(fastingService.getOverview).toHaveBeenCalledOnce();
        facade.startFasting();
        expect(fastingService.start).toHaveBeenCalledOnce();

        const replacement = { ...activeSession, id: entityId<'fasting-session'>('replacement') };
        reload.next({ ...baseOverview, currentSession: replacement });
        reload.complete();
        TestBed.tick();
        expect(facade.currentSession()).toEqual(replacement);
        expect(frontendObservability.recordFastingLifecycleEvent).not.toHaveBeenCalled();
    });

    it('shows started session even when overview refresh fails', () => {
        fastingService.start.mockReturnValueOnce(of(activeSession));
        fastingService.getOverviewStrict.mockReturnValueOnce(throwError(() => new Error('refresh failed')));

        facade.startFasting();

        expect(fastingService.start).toHaveBeenCalledTimes(1);
        TestBed.tick();
        expect(fastingService.getOverviewStrict).toHaveBeenCalledTimes(1);
        expect(facade.currentSession()).toEqual(activeSession);
        expect(facade.history()).toEqual([activeSession]);
        expect(frontendObservability.recordFastingLifecycleEvent).toHaveBeenCalledWith(
            'session.started',
            expect.objectContaining({ sessionId: activeSession.id }),
        );
    });
});

describe('FastingFacade cyclic transition recovery', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);

    it.each(['skip', 'postpone'] as const)('keeps one active row after %s and retries only the overview', async action => {
        const previous: FastingSession = { ...activeSession, planType: 'Cyclic', occurrenceKind: 'FastDay' };
        const older: FastingSession = {
            ...previous,
            id: entityId<'fasting-session'>('older'),
            startedAtUtc: utcInstant('2026-04-11T06:00:00Z'),
            endedAtUtc: previous.startedAtUtc,
            isCompleted: true,
            status: 'Completed',
        };
        const nextSession = {
            ...previous,
            id: entityId<'fasting-session'>('session-2'),
            startedAtUtc: utcInstant('2026-04-13T06:00:00Z'),
            occurrenceKind: 'EatDay',
            cyclicPhaseDayNumber: 2,
        } satisfies FastingSession;
        const command = action === 'skip' ? fastingService.skipCyclicDay : fastingService.postponeCyclicDay;
        const toast = new FdUiToastRef(vi.fn());
        toastService.error.mockReturnValueOnce(toast);
        facade.currentSession.set(previous);
        facade.history.set([previous, older]);
        command.mockReturnValueOnce(of(nextSession));
        fastingService.getOverviewStrict.mockReturnValueOnce(throwError(() => new Error('refresh failed')));

        if (action === 'skip') {
            facade.skipCyclicDay();
        } else {
            facade.postponeCyclicDay();
        }
        expect(facade.history()).toEqual([nextSession, older]);
        TestBed.tick();
        await waitForAsyncTasksAsync();
        TestBed.tick();
        expect(facade.currentSession()).toEqual(nextSession);
        expect(facade.history()).toEqual([nextSession, older]);
        expect(facade.overviewLoadError()).toBe(false);
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('FASTING.OVERVIEW_REFRESH_ERROR', { action: 'ERRORS.RETRY' });

        const ended: FastingSession = { ...previous, endedAtUtc: nextSession.startedAtUtc, status: 'Completed', isCompleted: true };
        const data = [nextSession, ended, older];
        fastingService.getOverviewStrict.mockReturnValueOnce(
            of({
                ...baseOverview,
                currentSession: nextSession,
                history: { ...baseOverview.history, data, totalItems: data.length, totalPages: 1 },
            }),
        );
        toast.notifyAction();
        TestBed.tick();
        expect(facade.history()).toEqual(data);
        expect(command).toHaveBeenCalledExactlyOnceWith(previous.id);
        expect(fastingService.getOverviewStrict).toHaveBeenCalledTimes(2);
    });
});

describe('FastingFacade receipt ownership', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);

    it('ignores a late history page and a second click during a pending cyclic transition', () => {
        const page = new Subject<PageOf<FastingSession>>();
        const transition = new Subject<FastingSession>();
        const nextSession = { ...activeSession, id: entityId<'fasting-session'>('next') };
        facade.currentSession.set(activeSession);
        facade.history.set([activeSession]);
        facade.historyTotalPages.set(HISTORY_PAGE);
        fastingService.getHistory.mockReturnValueOnce(page);
        fastingService.skipCyclicDay.mockReturnValueOnce(transition);
        fastingService.getOverviewStrict.mockReturnValueOnce(new Subject<FastingOverview>());
        facade.loadMoreHistory();
        TestBed.tick();
        expect(page.observed).toBe(true);
        facade.skipCyclicDay();
        facade.postponeCyclicDay();
        expect(fastingService.postponeCyclicDay).not.toHaveBeenCalled();
        transition.next(nextSession);
        transition.complete();
        page.next({ ...baseOverview.history, page: HISTORY_PAGE, data: [activeSession] });
        TestBed.tick();
        expect(page.observed).toBe(false);
        expect(facade.history()).toEqual([nextSession]);
        expect(facade.historyPage()).toBe(1);
    });

    it('dismisses the refresh action on leave without issuing a request', async () => {
        const dismiss = vi.fn();
        const toast = new FdUiToastRef(dismiss);
        toastService.error.mockReturnValueOnce(toast);
        fastingService.start.mockReturnValueOnce(of(activeSession));
        fastingService.getOverviewStrict.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.startFasting();
        TestBed.tick();
        await waitForAsyncTasksAsync();
        TestBed.tick();
        expect(toastService.error).toHaveBeenCalledOnce();
        TestBed.resetTestingModule();
        expect(dismiss).toHaveBeenCalledOnce();
        toast.notifyAction();
        expect(fastingService.getOverviewStrict).toHaveBeenCalledOnce();
    });
});

describe('FastingFacade plan ownership', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);

    it('prefers the current user’s saved plan and persists a new plan only while idle', () => {
        const key = 'fd_fasting_plan_selected';
        const saved = { ...DEFAULT_FASTING_PLAN, mode: 'extended', extendedHours: CUSTOM_EXTENDED_HOURS };
        userService.user.mockReturnValue({ id: 'selected' });
        localStorage.setItem(key, JSON.stringify(saved));
        fastingService.getOverview.mockReturnValueOnce(
            of({ ...baseOverview, history: { ...baseOverview.history, data: [activeSession] } }),
        );
        facade.initialize();
        TestBed.tick();
        expect(facade.plan()).toEqual(saved);
        expect(facade.customHours()).toBe(CUSTOM_EXTENDED_HOURS);

        const next = { ...DEFAULT_FASTING_PLAN, mode: 'cyclic' as const, eatDays: EATING_DAYS };
        facade.applyPlan(next);
        expect(localStorage.getItem(key)).toBe(JSON.stringify(next));
        facade.currentSession.set(activeSession);
        facade.applyPlan(DEFAULT_FASTING_PLAN);
        expect(facade.plan()).toEqual(next);
        expect(localStorage.getItem(key)).toBe(JSON.stringify(next));
    });

    it('falls back to a valid daily plan when neither storage nor history supplies a valid duration', () => {
        userService.user.mockReturnValue({ id: 'selected' });
        localStorage.setItem('fd_fasting_plan_selected', JSON.stringify({ mode: 'extended' }));
        const recent = { ...activeSession, initialPlannedDurationHours: 0 };
        fastingService.getOverview.mockReturnValueOnce(of({ ...baseOverview, history: { ...baseOverview.history, data: [recent] } }));
        facade.initialize();
        TestBed.tick();
        expect(facade.plan()).toEqual(DEFAULT_FASTING_PLAN);
        facade.applyPlan({ ...DEFAULT_FASTING_PLAN, intermittentHours: 0 });
        expect(facade.plan()).toEqual(DEFAULT_FASTING_PLAN);
    });

    it('slows down the live timer when the eating window ends without starting another session', () => {
        const last: FastingSession = {
            ...activeSession,
            planType: 'Intermittent',
            occurrenceKind: 'FastingWindow',
            plannedDurationHours: DEFAULT_FASTING_HOURS,
            endedAtUtc: utcInstant('2026-04-13T01:45:02Z'),
            status: 'Completed',
        };
        fastingService.getOverview.mockReturnValueOnce(of({ ...baseOverview, history: { ...baseOverview.history, data: [last] } }));
        facade.initialize();
        TestBed.tick();
        vi.advanceTimersByTime(TIMER_TICK_MS);
        expect(facade.now()).toEqual(new Date('2026-04-13T09:45:01Z'));
        vi.advanceTimersByTime(TIMER_TICK_MS);
        const end = new Date('2026-04-13T09:45:02Z');
        expect(facade.now()).toEqual(end);
        vi.advanceTimersByTime(TIMER_TICK_MS);
        expect(facade.now()).toEqual(end);
        vi.advanceTimersByTime(MINUTES_PER_HOUR * TIMER_TICK_MS);
        expect(facade.now()).toEqual(new Date('2026-04-13T09:46:02Z'));
        expect(fastingService.start).not.toHaveBeenCalled();
    });

    it('ignores Retry from a superseded overview before the toast is removed', async () => {
        const toast = new FdUiToastRef(vi.fn());
        toastService.error.mockReturnValueOnce(toast);
        fastingService.start.mockReturnValueOnce(of(activeSession));
        fastingService.getOverviewStrict.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.startFasting();
        TestBed.tick();
        await waitForAsyncTasksAsync();
        TestBed.tick();
        expect(toastService.error).toHaveBeenCalledOnce();
        facade.initialize();
        toast.notifyAction();
        TestBed.tick();
        expect(fastingService.getOverviewStrict).toHaveBeenCalledOnce();
        expect(fastingService.getOverview).toHaveBeenCalledOnce();
    });
});

describe('FastingFacade setup modes and target changes', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);

    it('keeps selected protocol valid when switching between setup modes', () => {
        facade.selectProtocol('Fast20Eat4');
        facade.selectMode('extended');

        expect(facade.selectedProtocol()).toBe('Fast24');

        facade.selectMode('intermittent');

        expect(facade.selectedProtocol()).toBe('Fast16Eat8');

        facade.selectProtocol('Fast18Eat6');
        facade.selectMode('cyclic');
        facade.selectMode('intermittent');

        expect(facade.selectedProtocol()).toBe('Fast18Eat6');
    });

    it('restores an intermittent protocol after switching from custom extended setup', () => {
        facade.selectMode('extended');
        facade.selectProtocol('Custom');
        facade.setCustomHours(CUSTOM_RESTORED_HOURS);

        facade.selectMode('intermittent');

        expect(facade.selectedProtocol()).toBe('Fast16Eat8');
        expect(facade.plannedDurationHours()).toBe(DEFAULT_FASTING_HOURS);
    });

    it('reduces target locally without overview refresh', () => {
        facade.currentSession.set({
            ...activeSession,
            protocol: 'Fast36',
            planType: 'Extended',
            occurrenceKind: 'FastDay',
            initialPlannedDurationHours: EXTENDED_PROTOCOL_HOURS,
            plannedDurationHours: EXTENDED_PROTOCOL_HOURS,
        });
        fastingService.reduceTarget.mockReturnValueOnce(
            of({
                ...activeSession,
                protocol: 'Fast36',
                planType: 'Extended',
                occurrenceKind: 'FastDay',
                initialPlannedDurationHours: EXTENDED_PROTOCOL_HOURS,
                addedDurationHours: -CUSTOM_REDUCE_HOURS,
                plannedDurationHours: REDUCED_PLANNED_HOURS,
            }),
        );
        facade.reduceTargetByHours(CUSTOM_REDUCE_HOURS);

        expect(fastingService.reduceTarget).toHaveBeenCalledWith(
            { reducedHours: CUSTOM_REDUCE_HOURS },
            expect.objectContaining({ id: activeSession.id, durationRevision: activeSession.durationRevision }),
        );
        expect(fastingService.getOverview).not.toHaveBeenCalled();
        expect(facade.currentSession()?.plannedDurationHours).toBe(REDUCED_PLANNED_HOURS);
    });

    it('does not reduce target beyond the remaining full hours', () => {
        facade.currentSession.set({
            ...activeSession,
            startedAtUtc: utcInstant('2026-04-12T10:00:00Z'),
            protocol: 'F24',
            planType: 'Extended',
            occurrenceKind: 'FastDay',
            initialPlannedDurationHours: DEFAULT_EXTEND_HOURS,
            plannedDurationHours: DEFAULT_EXTEND_HOURS,
        });

        expect(facade.maxReducibleHours()).toBe(0);

        facade.reduceTargetByHours(CUSTOM_REDUCE_HOURS);

        expect(fastingService.reduceTarget).not.toHaveBeenCalled();
    });
});

describe('FastingFacade lifecycle regression (1)', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);
    it('normalizes custom durations and cyclic days to the whole numbers accepted by the API', () => {
        facade.setCustomHours(Number.NaN);
        expect(facade.customHours()).toBe(1);
        facade.setCustomHours(FRACTIONAL_DRAFT_DURATION);
        facade.setCustomIntermittentFastHours(FRACTIONAL_DRAFT_DURATION);
        facade.setCyclicFastDays(FRACTIONAL_DRAFT_DURATION);
        facade.setCyclicEatDays(FRACTIONAL_DRAFT_DURATION);
        facade.setCyclicEatDayFastHours(FRACTIONAL_DRAFT_DURATION);
        facade.setExtendHours(FRACTIONAL_DRAFT_DURATION);
        facade.setReduceHours(FRACTIONAL_DRAFT_DURATION);

        expect([
            facade.customHours(),
            facade.customIntermittentFastHours(),
            facade.cyclicFastDays(),
            facade.cyclicEatDays(),
            facade.cyclicEatDayFastHours(),
            facade.extendHours(),
            facade.reduceHours(),
        ]).toEqual([1, 1, 1, 1, 1, 1, 1]);
    });
    it('clamps custom intervals and cyclic days before starting', () => {
        facade.selectMode('intermittent');
        facade.selectProtocol('CustomIntermittent');
        facade.setCustomIntermittentFastHours(0);
        expect(facade.plannedDurationHours()).toBe(1);
        facade.setCustomIntermittentFastHours(OUT_OF_RANGE_DURATION);
        expect(facade.plannedDurationHours()).toBe(MAX_INTERVAL_HOURS);
        facade.setCyclicPreset(2, EATING_DAYS);
        expect(facade.cyclicUsesCustomPreset()).toBe(false);
        expect([facade.cyclicFastDays(), facade.cyclicEatDays()]).toEqual([2, EATING_DAYS]);
        facade.selectCustomCyclicPreset();
        facade.setCyclicFastDays(0);
        facade.setCyclicEatDays(OUT_OF_RANGE_DURATION);
        expect(facade.cyclicUsesCustomPreset()).toBe(true);
        expect(facade.cyclicFastDays()).toBe(1);
        expect(facade.cyclicEatDays()).toBeLessThan(OUT_OF_RANGE_DURATION);
        facade.selectCyclicEatDayProtocol('Fast18Eat6');
        expect(facade.cyclicEatDayFastHours()).toBe(LONGER_INTERVAL_HOURS);
        facade.selectCyclicEatDayProtocol('CustomIntermittent');
        expect(facade.cyclicEatDayFastHours()).toBe(LONGER_INTERVAL_HOURS);
        facade.setCyclicEatDayFastHours(EXCESS_INTERVAL_HOURS);
        expect(facade.cyclicEatDayProtocol()).toBe('CustomIntermittent');
        expect(facade.cyclicEatDayFastHours()).toBe(MAX_INTERVAL_HOURS);
    });
    it('updates elapsed and remaining times and stops the timer after destruction', () => {
        const startedAtUtc = new Date(Date.now() - 2 * MINUTES_PER_HOUR * MINUTES_PER_HOUR * TIMER_TICK_MS).toISOString();
        fastingService.getOverview.mockReturnValueOnce(
            of({ ...baseOverview, currentSession: { ...activeSession, startedAtUtc: utcInstant(startedAtUtc) } }),
        );
        facade.initialize();
        TestBed.tick();
        expect(facade.isActive()).toBe(true);
        expect(facade.elapsedFormatted()).toBe('02:00:00');
        expect(facade.remainingFormatted()).toBe('14:00:00');
        expect(facade.progressPercent()).toBeCloseTo(INITIAL_PROGRESS_PERCENT);
        expect(facade.isOvertime()).toBe(false);
        vi.advanceTimersByTime(TIMER_TICK_MS);
        expect(facade.elapsedFormatted()).toBe('02:00:01');
        TestBed.resetTestingModule();
        const last = facade.now();
        vi.advanceTimersByTime(TIMER_TICK_MS);
        expect(facade.now()).toBe(last);
    });
});

describe('FastingFacade lifecycle regression (2)', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);
    it('extends the active session and replaces its history entry', () => {
        facade.currentSession.set(activeSession);
        facade.history.set([activeSession]);
        const updated = { ...activeSession, plannedDurationHours: 24, addedDurationHours: 8 };
        fastingService.extend.mockReturnValueOnce(of(updated));
        facade.setExtendHours(CUSTOM_REDUCE_HOURS);
        facade.extendByHours(facade.extendHours());
        expect(fastingService.extend).toHaveBeenCalledWith({ additionalHours: 8 }, activeSession);
        expect(facade.currentSession()).toEqual(updated);
        expect(facade.history()).toEqual([updated]);
        expect(facade.isExtending()).toBe(false);
    });
    it.each(['Fasting.SessionChanged', 'Concurrency.Conflict', 'Fasting.NoActiveSession'])(
        'reloads the session without reapplying a duration change after %s',
        code => {
            const updated = { ...activeSession, durationRevision: activeSession.durationRevision + 1 };
            facade.currentSession.set(activeSession);
            fastingService.extend.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ error: { error: code } })));
            fastingService.getOverview.mockReturnValueOnce(of({ ...baseOverview, currentSession: updated }));

            facade.extendByHours(CUSTOM_REDUCE_HOURS);
            TestBed.tick();

            expect(fastingService.extend).toHaveBeenCalledOnce();
            expect(fastingService.getOverview).toHaveBeenCalledOnce();
            expect(facade.currentSession()).toEqual(updated);
            expect(toastService.error).toHaveBeenCalledWith('FASTING.SESSION_CHANGED');
        },
    );
    it('preserves the session after failed extension and releases loading', () => {
        facade.currentSession.set(activeSession);
        fastingService.extend.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.extendByHours(CUSTOM_REDUCE_HOURS);
        expect(facade.currentSession()).toEqual(activeSession);
        expect(facade.isExtending()).toBe(false);
    });
});

describe('FastingFacade lifecycle regression (3)', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);
    it.each(['skip', 'postpone'] as const)('updates the cyclic day after %s', action => {
        facade.currentSession.set(activeSession);
        const updated = { ...activeSession, planType: 'Cyclic' as const, cyclicPhaseDayNumber: 2 };
        fastingService.skipCyclicDay.mockReturnValueOnce(of(updated));
        fastingService.postponeCyclicDay.mockReturnValueOnce(of(updated));
        fastingService.getOverviewStrict.mockReturnValueOnce(of({ ...baseOverview, currentSession: updated }));
        if (action === 'skip') {
            facade.skipCyclicDay();
        } else {
            facade.postponeCyclicDay();
        }
        expect(facade.currentSession()).toEqual(updated);
        TestBed.tick();
        expect(fastingService.getOverviewStrict).toHaveBeenCalledTimes(1);
        expect(facade.isUpdatingCycle()).toBe(false);
    });
    it('cancels pending cycle mutations on destruction', () => {
        facade.currentSession.set(activeSession);
        const pending = new Subject<FastingSession>();
        fastingService.postponeCyclicDay.mockReturnValueOnce(pending);
        facade.postponeCyclicDay();
        expect(facade.isUpdatingCycle()).toBe(true);
        TestBed.resetTestingModule();
        expect(pending.observed).toBe(false);
        expect(facade.isUpdatingCycle()).toBe(false);
        expect(fastingService.getOverviewStrict).not.toHaveBeenCalled();
    });
});

describe('FastingFacade lifecycle regression (4)', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);
    it('toggles symptoms and resets check-in drafts from the confirmed session', () => {
        facade.currentSession.set({ ...activeSession, symptoms: ['headache'], checkInNotes: 'saved' });
        facade.toggleSymptom('fatigue');
        expect(facade.selectedSymptoms()).toContain('fatigue');
        facade.toggleSymptom('fatigue');
        expect(facade.selectedSymptoms()).not.toContain('fatigue');
        facade.setCheckInNotes('draft');
        facade.resetCheckInDraft();
        expect(facade.selectedSymptoms()).toEqual(['headache']);
        expect(facade.checkInNotes()).toBe('saved');
    });
    it('does not save a check-in without an active session', () => {
        facade.saveCheckIn();
        facade.currentSession.set({ ...activeSession, endedAtUtc: utcInstant(new Date().toISOString()) });
        facade.saveCheckIn();
        expect(fastingService.updateCheckIn).not.toHaveBeenCalled();
    });
});

describe('FastingFacade prompt visibility', () => {
    beforeEach(setupFacade);
    afterEach(teardownFacade);
    const prompt: FastingMessage = { id: 'check-in', titleKey: 'TITLE', bodyKey: 'BODY', tone: 'neutral', bodyParams: null };

    it('hides prompts without a running session or a message', () => {
        expect(facade.isPromptVisible(null, prompt)).toBe(false);
        expect(facade.isPromptVisible(activeSession, null)).toBe(false);
        expect(facade.isPromptVisible({ ...activeSession, endedAtUtc: utcInstant(new Date().toISOString()) }, prompt)).toBe(false);
        facade.dismissPrompt(prompt.id);
        facade.snoozePrompt(prompt.id);
        expect(facade.promptState()).toEqual({});
    });

    it('dismisses only the current session prompt and persists its state', () => {
        facade.currentSession.set(activeSession);
        expect(facade.isPromptVisible(activeSession, prompt)).toBe(true);
        facade.dismissPrompt(prompt.id);
        expect(facade.isPromptVisible(activeSession, prompt)).toBe(false);
        expect(facade.isPromptVisible({ ...activeSession, id: entityId<'fasting-session'>('another') }, prompt)).toBe(true);
        expect(Object.values(facade.promptState())).toEqual([{ dismissed: true }]);
    });

    it('shows a snoozed prompt again only after the saved deadline', () => {
        facade.currentSession.set(activeSession);
        facade.snoozePrompt(prompt.id);
        expect(facade.isPromptVisible(activeSession, prompt)).toBe(false);
        const state = Object.values(facade.promptState())[0];
        const deadline = Date.parse(state?.snoozedUntilUtc ?? '');
        expect(Number.isFinite(deadline)).toBe(true);
        facade.now.set(new Date(deadline - 1));
        expect(facade.isPromptVisible(activeSession, prompt)).toBe(false);
        facade.now.set(new Date(deadline));
        expect(facade.isPromptVisible(activeSession, prompt)).toBe(true);
    });
});

type FastingServiceMock = {
    getOverview: ReturnType<typeof vi.fn>;
    getOverviewStrict: ReturnType<typeof vi.fn>;
    getHistory: ReturnType<typeof vi.fn>;
    updateCheckIn: ReturnType<typeof vi.fn>;
    end: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    extend: ReturnType<typeof vi.fn>;
    reduceTarget: ReturnType<typeof vi.fn>;
    skipCyclicDay: ReturnType<typeof vi.fn>;
    postponeCyclicDay: ReturnType<typeof vi.fn>;
};

function setupFacade(): void {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-13T09:45:00Z'));

    activeSession = createActiveSession();
    baseOverview = createBaseOverview();
    fastingService = createFastingServiceMock(baseOverview);
    frontendObservability = {
        recordFastingLifecycleEvent: vi.fn(),
    };
    userService = {
        user: vi.fn(() => ({
            fastingCheckInReminderHours: REMINDER_HOURS,
            fastingCheckInFollowUpReminderHours: FOLLOW_UP_REMINDER_HOURS,
        })),
    };

    localStorage.clear();
    toastService = { error: vi.fn().mockImplementation(() => new FdUiToastRef(vi.fn())) };

    TestBed.configureTestingModule({
        providers: [
            FastingFacade,
            { provide: FastingService, useValue: fastingService },
            { provide: FrontendObservabilityService, useValue: frontendObservability },
            { provide: UserService, useValue: userService },
            { provide: TranslateService, useValue: { instant: (key: string): string => key } },
            { provide: FdUiToastService, useValue: toastService },
        ],
    });

    facade = TestBed.inject(FastingFacade);
}

function teardownFacade(): void {
    vi.clearAllTimers();
    vi.useRealTimers();
}

function createFastingServiceMock(overview: FastingOverview): FastingServiceMock {
    return {
        getOverview: vi.fn().mockReturnValue(of(overview)),
        getOverviewStrict: vi.fn().mockReturnValue(of(overview)),
        getHistory: vi
            .fn()
            .mockReturnValue(of({ data: [], page: HISTORY_PAGE, limit: 10, totalPages: HISTORY_PAGE, totalItems: HISTORY_TOTAL_ITEMS })),
        updateCheckIn: vi.fn(),
        end: vi.fn(),
        start: vi.fn(),
        extend: vi.fn(),
        reduceTarget: vi.fn(),
        skipCyclicDay: vi.fn(),
        postponeCyclicDay: vi.fn(),
    };
}

function createActiveSession(): FastingSession {
    return {
        id: entityId<'fasting-session'>('session-1'),
        startedAtUtc: utcInstant('2026-04-12T06:00:00Z'),
        endedAtUtc: null,
        initialPlannedDurationHours: DEFAULT_FASTING_HOURS,
        addedDurationHours: 0,
        durationRevision: 0,
        plannedDurationHours: DEFAULT_FASTING_HOURS,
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

function createBaseOverview(): FastingOverview {
    return {
        currentSession: null,
        stats: {
            totalCompleted: 2,
            currentStreak: 1,
            averageDurationHours: DEFAULT_FASTING_HOURS,
            completionRateLast30Days: COMPLETION_RATE,
            checkInRateLast30Days: CHECK_IN_RATE,
            lastCheckInAtUtc: null,
            topSymptom: null,
        },
        insights: {
            alerts: [],
            insights: [],
        },
        history: {
            data: [],
            page: 1,
            limit: 10,
            totalPages: 0,
            totalItems: 0,
        },
    };
}
