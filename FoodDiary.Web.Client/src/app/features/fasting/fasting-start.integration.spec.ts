import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { NEVER, of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { FrontendObservabilityService } from '../../services/frontend-observability.service';
import { UserService } from '../../shared/api/user.service';
import { LocalizationService } from '../../shared/i18n/localization.service';
import type { FastingOverview, FastingSession } from '../../shared/models/fasting.data';
import { utcInstant } from '../../shared/models/semantics/date-value';
import { entityId } from '../../shared/models/semantics/entity-id';
import { FastingService } from './api/fasting.service';
import fastingRoutes from './fasting.routes';
import { DEFAULT_FASTING_PLAN, planFromSession } from './lib/fasting-plan';
import { fastingStartIssue } from './lib/fasting-time';

const BEFORE_MIDNIGHT = '2026-12-30T20:50:00Z';
const AFTER_MIDNIGHT = '2026-12-30T21:01:00Z';
const CHECK_IN = 'fd-fasting-check-in-dialog';
const START = 'fd-fasting-start-dialog';
const CONFIRM = 'fd-fasting-safety-dialog';
const CHECK_IN_URL = '/fasting?intent=check-in&sessionId=legacy-cycle&source=push#details';

function session(overrides: Partial<FastingSession> = {}): FastingSession {
    return {
        id: entityId<'fasting-session'>('legacy-cycle'),
        startedAtUtc: utcInstant('2026-12-20T11:00:00Z'),
        endedAtUtc: utcInstant('2026-12-21T11:00:00Z'),
        initialPlannedDurationHours: 24,
        addedDurationHours: 0,
        durationRevision: 0,
        plannedDurationHours: 24,
        protocol: 'Cyclic',
        planType: 'Cyclic',
        occurrenceKind: 'FastDay',
        cyclicFastDays: null,
        cyclicEatDays: null,
        cyclicEatDayFastHours: null,
        cyclicEatDayEatingWindowHours: null,
        cyclicPhaseDayNumber: null,
        cyclicPhaseDayTotal: null,
        isCompleted: true,
        status: 'Completed',
        notes: null,
        checkInAtUtc: null,
        hungerLevel: null,
        energyLevel: null,
        moodLevel: null,
        symptoms: [],
        checkInNotes: null,
        checkIns: [],
        ...overrides,
    };
}

function overview(entry: FastingSession): FastingOverview {
    return {
        currentSession: entry.endedAtUtc === null ? entry : null,
        stats: {
            totalCompleted: entry.isCompleted ? 1 : 0,
            currentStreak: 0,
            averageDurationHours: 0,
            completionRateLast30Days: 0,
            checkInRateLast30Days: 0,
            lastCheckInAtUtc: null,
            topSymptom: null,
        },
        insights: { alerts: [], insights: [] },
        history: { data: [entry], page: 1, limit: 10, totalPages: 1, totalItems: 1 },
    };
}

type StartFixture = {
    harness: RouterTestingHarness;
    loadAsync: (entry: FastingSession) => Promise<void>;
    start: Mock<FastingService['start']>;
    getHistory: Mock<FastingService['getHistory']>;
    toast: Record<'error' | 'info' | 'success', Mock>;
};

async function openRouteAsync(url = '/fasting'): Promise<StartFixture> {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(BEFORE_MIDNIGHT));
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false })),
    );
    const response = new Subject<FastingOverview>();
    const start = vi.fn<FastingService['start']>().mockReturnValue(NEVER);
    const getHistory = vi.fn<FastingService['getHistory']>();
    const toast = { error: vi.fn(), info: vi.fn(), success: vi.fn() };
    TestBed.configureTestingModule({
        providers: [
            provideRouter([{ path: 'fasting', children: fastingRoutes }]),
            provideTranslateTesting(),
            { provide: FastingService, useValue: { getOverview: (): Subject<FastingOverview> => response, start, getHistory } },
            { provide: UserService, useValue: { user: signal({ timeZoneId: 'Europe/Moscow' }) } },
            { provide: LocalizationService, useValue: { getCurrentLanguage: (): string => 'en' } },
            { provide: FrontendObservabilityService, useValue: { recordFastingLifecycleEvent: vi.fn() } },
            { provide: FdUiToastService, useValue: toast },
        ],
    });
    TestBed.inject(TranslateService).use('en');
    const harness = await RouterTestingHarness.create(url);
    const loadAsync = async (entry: FastingSession): Promise<void> => {
        response.next(overview(entry));
        response.complete();
        TestBed.tick();
        await harness.fixture.whenStable();
        harness.detectChanges();
    };
    return { harness, loadAsync, start, getHistory, toast };
}

function click(selector: string | RouterTestingHarness, label: string): void {
    const root = typeof selector === 'string' ? document.querySelector(selector) : selector.routeNativeElement;
    if (!(root instanceof HTMLElement)) {
        throw new TypeError(`Missing view for ${label}`);
    }
    const button = Array.from(root.querySelectorAll('button')).find(candidate => {
        const content = candidate.querySelector('.fd-ui-button__label') ?? candidate;
        return candidate.getAttribute('aria-label')?.startsWith(label) === true || content.textContent.trim() === label;
    });
    if (button === undefined || button.disabled) {
        throw new Error(`Expected an enabled ${label} button in ${root.tagName}`);
    }
    button.click();
    TestBed.tick();
}

afterEach(() => {
    TestBed.inject(FdUiDialogService).closeAll();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('Fasting setup and start', () => {
    it('repeats legacy cycles as 1:1 without borrowing the last custom cycle or losing other modes', () => {
        const previous = { ...DEFAULT_FASTING_PLAN, intermittentHours: 18, fastDays: 3, eatDays: 4, eatWindowHours: 9 };
        expect(planFromSession(session(), previous)).toEqual({
            ...previous,
            mode: 'cyclic',
            fastDays: 1,
            eatDays: 1,
            eatWindowHours: 8,
        });
        const inferredWindow = 10;
        const explicitWindow = 11;
        expect(planFromSession(session({ cyclicEatDayFastHours: 14 })).eatWindowHours).toBe(inferredWindow);
        expect(planFromSession(session({ cyclicEatDayEatingWindowHours: explicitWindow })).eatWindowHours).toBe(explicitWindow);
    });

    it('enforces the elapsed 48-hour limit even for yesterday in the profile zone', () => {
        const now = new Date('2026-10-25T22:30:00Z');
        const zone = 'Europe/Berlin';
        expect(fastingStartIssue(new Date('2026-10-23T22:29:00Z'), now, zone)).toBe('FASTING.PLAN.INVALID_TIME');
        expect(fastingStartIssue(new Date('2026-10-23T22:30:00Z'), now, zone)).toBeNull();
        expect(fastingStartIssue(now, now, zone, now.toISOString())).toBeNull();
        expect(fastingStartIssue(new Date('2026-10-25T22:00:00Z'), now, zone, now.toISOString())).toBe('FASTING.PLAN.OVERLAP');
    });

    it('keeps a manually selected date fixed when the editor stays open across midnight', async () => {
        const { harness, loadAsync } = await openRouteAsync();
        await loadAsync(session({ cyclicFastDays: 2 }));
        click(harness, 'FASTING.PLAN.CHANGE_TIME');
        expect(document.querySelector(START)?.textContent).toContain('FASTING.PLAN.FIRST_DAY_END');
        click(START, 'FASTING.PLAN.YESTERDAY');
        vi.setSystemTime(new Date(AFTER_MIDNIGHT));
        click(START, 'FASTING.PLAN.APPLY');
        expect(document.querySelector(`${START} [role="alert"]`)?.textContent).toContain('FASTING.PLAN.INVALID_TIME');
        click(START, 'FASTING.PLAN.YESTERDAY');
        click(START, 'FASTING.PLAN.APPLY');
        expect(document.querySelector(START)).toBeNull();
    });

    it('rejects a backdated timer if the date expires while waiting for confirmation', async () => {
        const { harness, loadAsync, start, toast } = await openRouteAsync();
        await loadAsync(session({ planType: 'Extended', protocol: 'Fast24' }));
        click(harness, 'FASTING.PLAN.CHANGE_TIME');
        click(START, 'FASTING.PLAN.YESTERDAY');
        click(START, 'FASTING.PLAN.APPLY');
        click(harness, 'FASTING.PLAN.START_AT');
        vi.setSystemTime(new Date(AFTER_MIDNIGHT));
        click(CONFIRM, 'FASTING.PLAN.START_AT');
        expect(start).not.toHaveBeenCalled();
        expect(toast.error).toHaveBeenCalledWith('FASTING.PLAN.INVALID_TIME');
        expect(document.querySelector(START)).toBeInstanceOf(HTMLElement);
    });

    it('validates an intermittent timer on the start click as well', async () => {
        const { harness, loadAsync, start } = await openRouteAsync();
        await loadAsync(
            session({ planType: 'Intermittent', protocol: 'Fast16Eat8', initialPlannedDurationHours: 16, plannedDurationHours: 16 }),
        );
        click(harness, 'FASTING.PLAN.CHANGE_TIME');
        click(START, 'FASTING.PLAN.YESTERDAY');
        click(START, 'FASTING.PLAN.APPLY');
        vi.setSystemTime(new Date(AFTER_MIDNIGHT));
        click(harness, 'FASTING.PLAN.START_AT');
        expect(start).not.toHaveBeenCalled();
        expect(document.querySelector(START)).toBeInstanceOf(HTMLElement);
    });
});

describe('Fasting check-in links', () => {
    it('reports a failed history request while the session link still owns the page', async () => {
        const { loadAsync, toast, getHistory } = await openRouteAsync(CHECK_IN_URL);
        getHistory.mockReturnValue(throwError(() => new Error('offline')));
        await loadAsync(session());
        expect(toast.error).toHaveBeenCalledWith('FASTING.REQUEST_ERROR');
    });

    it.each([true, false])('ignores a late session lookup after leaving the page (failed=%s)', async failed => {
        const { harness, loadAsync, toast, getHistory } = await openRouteAsync(CHECK_IN_URL);
        const history = new Subject<FastingOverview['history']>();
        getHistory.mockReturnValue(history);
        await loadAsync(session());
        expect(getHistory).toHaveBeenCalledOnce();
        await harness.navigateByUrl('/fasting?source=new');
        if (failed) {
            history.error(new Error('offline'));
        } else {
            history.next(overview(session()).history);
        }
        await harness.fixture.whenStable();
        expect(toast.error).not.toHaveBeenCalled();
        expect(document.querySelector('fd-fasting-session-details-dialog')).toBeNull();
    });
});

describe('Fasting reminder navigation', () => {
    it('keeps the reminder pending when navigation fails to clear the one-time intent', async () => {
        const { loadAsync, toast } = await openRouteAsync(CHECK_IN_URL);
        const router = TestBed.inject(Router);
        const navigate = vi.spyOn(router, 'navigate').mockResolvedValueOnce(false);
        await loadAsync(session({ status: 'Active', endedAtUtc: null, isCompleted: false, startedAtUtc: utcInstant(BEFORE_MIDNIGHT) }));
        expect(navigate).toHaveBeenCalledOnce();
        expect(router.url).toBe(CHECK_IN_URL);
        expect(document.querySelector(CHECK_IN)).toBeNull();
        expect(toast.info).not.toHaveBeenCalled();
    });

    it('opens the linked older session without replacing the overview or replaying the notification', async () => {
        const { loadAsync, getHistory } = await openRouteAsync('/fasting?intent=session-complete&sessionId=older&source=push');
        const id = entityId<'fasting-session'>('older');
        getHistory.mockReturnValue(of(overview(session({ id, notes: 'Earlier session' })).history));
        await loadAsync(session());
        expect(getHistory).toHaveBeenCalledExactlyOnceWith({ sessionId: id, page: 1, limit: 1 });
        expect(document.querySelector('fd-fasting-session-details-dialog')?.textContent).toContain('Earlier session');
        expect(TestBed.inject(Router).url).toBe('/fasting?source=push');
    });

    it('silently consumes completion links without a session id', async () => {
        const { loadAsync, getHistory, toast } = await openRouteAsync('/fasting?intent=session-complete');
        await loadAsync(session());
        expect(TestBed.inject(Router).url).toBe('/fasting');
        expect(getHistory).not.toHaveBeenCalled();
        expect(toast.info).not.toHaveBeenCalled();
    });

    it('never substitutes the most recent session for a missing one', async () => {
        const { loadAsync, getHistory, toast } = await openRouteAsync('/fasting?intent=session-complete&sessionId=missing');
        getHistory.mockReturnValue(of(overview(session()).history));
        await loadAsync(session());
        expect(toast.info).toHaveBeenCalledExactlyOnceWith('FASTING.PLAN.SESSION_MISSING');
        expect(document.querySelector('fd-fasting-session-details-dialog')).toBeNull();
    });

    it('waits for the active session and consumes only the check-in intent once', async () => {
        const { loadAsync } = await openRouteAsync(CHECK_IN_URL);
        expect(document.querySelector(CHECK_IN)).toBeNull();
        await loadAsync(session({ status: 'Active', endedAtUtc: null, isCompleted: false, startedAtUtc: utcInstant(BEFORE_MIDNIGHT) }));
        expect(document.querySelectorAll(CHECK_IN)).toHaveLength(1);
        expect(TestBed.inject(Router).url).toBe('/fasting?source=push#details');
        TestBed.inject(FdUiDialogService).closeAll();
        TestBed.tick();
        expect(document.querySelector(CHECK_IN)).toBeNull();
    });

    it.each([true, false])('opens only the original session for an expired reminder (new fast active=%s)', async active => {
        const { loadAsync, getHistory } = await openRouteAsync(CHECK_IN_URL);
        getHistory.mockReturnValue(of(overview(session({ notes: 'Original session' })).history));
        await loadAsync(
            active
                ? session({ id: entityId<'fasting-session'>('new'), status: 'Active', endedAtUtc: null, isCompleted: false })
                : session(),
        );
        expect(getHistory).toHaveBeenCalledExactlyOnceWith({ sessionId: 'legacy-cycle', page: 1, limit: 1 });
        expect(document.querySelector(CHECK_IN)).toBeNull();
        expect(document.querySelector('fd-fasting-session-details-dialog')?.textContent).toContain('Original session');
        expect(TestBed.inject(Router).url).toBe('/fasting?source=push#details');
    });

    it('does not attach a legacy push without a session id to the active fast', async () => {
        const { loadAsync, toast, getHistory } = await openRouteAsync('/fasting?intent=check-in&source=push');
        await loadAsync(session({ status: 'Active', endedAtUtc: null, isCompleted: false }));
        expect(getHistory).not.toHaveBeenCalled();
        expect(document.querySelector(CHECK_IN)).toBeNull();
        expect(toast.info).toHaveBeenCalledExactlyOnceWith('FASTING.PLAN.SESSION_MISSING');
        expect(TestBed.inject(Router).url).toBe('/fasting?source=push');
    });
});
