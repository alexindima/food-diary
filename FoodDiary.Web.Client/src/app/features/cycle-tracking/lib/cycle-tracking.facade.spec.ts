import { type HttpRequest, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { submit } from '@angular/forms/signals';
import { finalize, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { environment } from '../../../../environments/environment';
import { requiredItem } from '../../../../testing/required-item';
import { UserService } from '../../../shared/api/user.service';
import { formatDateInputValue } from '../../../shared/lib/local-date.utils';
import {
    BLEEDING_TYPE_BLEEDING,
    CYCLE_CONSENT_PURPOSE_CYCLE_TRACKING,
    CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS,
    CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
    CYCLE_FLOW_MEDIUM,
    CYCLE_TRACKING_MODE_PERIOD_TRACKING,
    type CycleLogDay,
    type CycleNutritionSummary,
    type CycleResponse,
    OVULATION_TEST_RESULT_POSITIVE,
} from '../../../shared/models/cycle.data';
import { calendarDate, utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';
import { CyclesService } from '../api/cycles.service';
import { CycleDayFacade } from './cycle-day.facade';
import { CycleEpisodeFacade } from './cycle-episode.facade';
import { CycleFactorFacade } from './cycle-factor.facade';
import { CycleSettingsFacade } from './cycle-settings.facade';
import { CycleTrackingFacade } from './cycle-tracking.facade';
import { CycleTrackingStateFacade } from './cycle-tracking-state.facade';

const NOTE_LIMIT = 1024;
const CERVICAL_LIMIT = 128;
const TEMPERATURE_MIN = 34;
const TEMPERATURE_MAX = 42;
const EMOJI_NOTE_LIMIT = NOTE_LIMIT / 2;
const LOGGED_CYCLE_DAYS = 4;
const FRACTIONAL_DAY = 0.5;
const SEVERE_SYMPTOM_INTENSITY = 9;

let facade: CycleTrackingFacade;
let cyclesService: {
    clearDay: ReturnType<typeof vi.fn<CyclesService['clearDay']>>;
    confirmPeriodStart: ReturnType<typeof vi.fn<CyclesService['confirmPeriodStart']>>;
    create: ReturnType<typeof vi.fn<CyclesService['create']>>;
    deleteMenstrualEpisode: ReturnType<typeof vi.fn<CyclesService['deleteMenstrualEpisode']>>;
    getCurrent: ReturnType<typeof vi.fn<CyclesService['getCurrent']>>;
    getNutritionSummary: ReturnType<typeof vi.fn<CyclesService['getNutritionSummary']>>;
    upsertDay: ReturnType<typeof vi.fn<CyclesService['upsertDay']>>;
    upsertFactor: ReturnType<typeof vi.fn<CyclesService['upsertFactor']>>;
    updateSettings: ReturnType<typeof vi.fn<CyclesService['updateSettings']>>;
    updateConsent: ReturnType<typeof vi.fn<CyclesService['updateConsent']>>;
    updateMenstrualEpisode: ReturnType<typeof vi.fn<CyclesService['updateMenstrualEpisode']>>;
};

const localDay = signal(new Date());
const calendarUser = signal<{ timeZoneId: string } | null>(null);
beforeEach(() => {
    localDay.set(new Date());
    calendarUser.set(null);
    cyclesService = {
        getCurrent: vi.fn<CyclesService['getCurrent']>().mockReturnValue(of(createCycleResponse())),
        getNutritionSummary: vi.fn<CyclesService['getNutritionSummary']>().mockReturnValue(of(createNutritionSummary())),
        clearDay: vi.fn<CyclesService['clearDay']>().mockReturnValue(of(void 0)),
        confirmPeriodStart: vi.fn<CyclesService['confirmPeriodStart']>().mockReturnValue(of(createCycleResponse())),
        create: vi.fn<CyclesService['create']>().mockReturnValue(
            of({
                ...createCycleResponse(),
                id: entityId<'cycle-profile'>('cycle-2'),
                trackingStartDate: calendarDate('2026-04-03T00:00:00Z'),
                averageCycleLength: 30,
                averagePeriodLength: 6,
                lutealLength: 15,
                predictions: null,
            }),
        ),
        deleteMenstrualEpisode: vi
            .fn<CyclesService['deleteMenstrualEpisode']>()
            .mockReturnValue(of({ ...createCycleResponse(), menstrualEpisodes: [] })),
        upsertDay: vi.fn<CyclesService['upsertDay']>().mockReturnValue(of(createCycleLogDay())),
        updateSettings: vi.fn<CyclesService['updateSettings']>().mockReturnValue(of(createCycleResponse())),
        updateConsent: vi.fn<CyclesService['updateConsent']>().mockReturnValue(of(createCycleResponse())),
        upsertFactor: vi.fn<CyclesService['upsertFactor']>().mockReturnValue(
            of({
                ...createCycleResponse(),
                factors: [
                    {
                        id: entityId<'cycle-factor'>('factor-1'),
                        cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                        type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
                        startDate: calendarDate('2026-04-01T00:00:00.000Z'),
                        endDate: null,
                        notes: 'pill',
                    },
                ],
            }),
        ),
        updateMenstrualEpisode: vi.fn<CyclesService['updateMenstrualEpisode']>().mockReturnValue(
            of({
                ...createCycleResponse(),
                menstrualEpisodes: [
                    {
                        id: entityId<'menstrual-episode'>('episode-1'),
                        cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                        startDate: calendarDate('2026-04-01T00:00:00.000Z'),
                        endDate: calendarDate('2026-04-05T00:00:00.000Z'),
                        status: 1,
                        excludedFromPredictions: true,
                    },
                ],
            }),
        ),
    };

    TestBed.configureTestingModule({
        providers: [
            { provide: CurrentLocalDayService, useValue: { today: localDay } },
            { provide: UserService, useValue: { user: calendarUser } },
            provideHttpClient(),
            provideHttpClientTesting(),
            CycleTrackingFacade,
            CycleTrackingStateFacade,
            CycleSettingsFacade,
            CycleDayFacade,
            CycleFactorFacade,
            CycleEpisodeFacade,
            { provide: CyclesService, useValue: cyclesService },
        ],
    });

    facade = TestBed.inject(CycleTrackingFacade);
});

describe('CycleTrackingFacade read lifetime', () => {
    it.each(['success', 'failure'] as const)('isolates replacement nutrition while the previous read reports %s', outcome => {
        const expectedReads = 3;
        const original = withNutritionConsent(createCycleResponse());
        const replacement = withNutritionConsent({
            ...original,
            id: entityId<'cycle-profile'>('cycle-2'),
            factors: [],
            menstrualEpisodes: [],
            predictions: null,
        });
        const originalSummary = createNutritionSummary();
        const previousRead = new Subject<CycleNutritionSummary | null>();
        const replacementRead = new Subject<CycleNutritionSummary | null>();
        cyclesService.getCurrent.mockReturnValueOnce(of(original)).mockReturnValueOnce(of(original)).mockReturnValueOnce(of(replacement));
        cyclesService.getNutritionSummary
            .mockReturnValueOnce(of(originalSummary))
            .mockReturnValueOnce(previousRead)
            .mockReturnValueOnce(replacementRead);

        initializeFacade();
        expect(facade.nutritionSummary()).toBe(originalSummary);
        initializeFacade();
        expect(previousRead.observed).toBe(true);
        expect(facade.nutritionSummary()).toBe(originalSummary);

        initializeFacade();
        expect(facade.cycle()?.id).toBe(replacement.id);
        expect(previousRead.observed).toBe(false);
        expect(replacementRead.observed).toBe(true);
        if (outcome === 'success') {
            previousRead.next(originalSummary);
            previousRead.complete();
        } else {
            previousRead.error(new Error('Previous nutrition request failed'));
        }
        expect(facade.nutritionSummary()).toBeNull();
        expect(facade.isLoadingNutritionSummary()).toBe(true);
        expect(TestBed.inject(CycleTrackingStateFacade).nutritionError()).toBeNull();

        const replacementSummary = { ...originalSummary, loggedCycleDays: originalSummary.loggedCycleDays + 1 };
        replacementRead.next(replacementSummary);
        replacementRead.complete();
        expect(facade.nutritionSummary()).toBe(replacementSummary);
        expect(facade.isLoadingNutritionSummary()).toBe(false);
        expect(cyclesService.getNutritionSummary).toHaveBeenCalledTimes(expectedReads);
    });
});

describe('CycleTrackingFacade nutrition read cancellation', () => {
    it('retains a settled empty nutrition result only for the same profile and period', () => {
        const refresh = new Subject<CycleNutritionSummary | null>();
        cyclesService.getNutritionSummary.mockReturnValueOnce(of(null)).mockReturnValueOnce(refresh);
        initializeFacade();
        expect(facade.hasNutritionResult()).toBe(true);
        initializeFacade();
        expect(facade.isLoadingNutritionSummary()).toBe(true);
        expect(facade.hasNutritionResult()).toBe(true);
        cyclesService.getCurrent.mockReturnValueOnce(of(null));
        initializeFacade();
        expect(facade.hasProfileResult()).toBe(true);
        expect(facade.hasNutritionResult()).toBe(false);
    });

    it('cancels a nutrition read when the profile disappears and ignores its late response', () => {
        const pending = new Subject<CycleNutritionSummary | null>();
        cyclesService.getNutritionSummary.mockReturnValue(pending);
        initializeFacade();
        expect(pending.observed).toBe(true);
        cyclesService.getCurrent.mockReturnValueOnce(of(null));
        initializeFacade();
        expect(pending.observed).toBe(false);
        pending.next(createNutritionSummary());
        expect(facade.cycle()).toBeNull();
        expect(facade.nutritionSummary()).toBeNull();
        expect(facade.isLoadingNutritionSummary()).toBe(false);
    });

    it('cancels superseded nutrition reads and keeps the latest summary', () => {
        const first = new Subject<CycleNutritionSummary | null>();
        const second = new Subject<CycleNutritionSummary | null>();
        cyclesService.getNutritionSummary.mockReturnValueOnce(first).mockReturnValueOnce(second);
        initializeFacade();
        initializeFacade();
        expect(first.observed).toBe(false);
        const latest = createNutritionSummary();
        second.next(latest);
        first.next(null);
        expect(facade.nutritionSummary()).toEqual(latest);
        expect(facade.isLoadingNutritionSummary()).toBe(false);
    });

    it('recovers a failed nutrition read without an unhandled error', () => {
        cyclesService.getNutritionSummary.mockReturnValueOnce(throwError(() => new Error('unavailable')));
        initializeFacade();
        const state = TestBed.inject(CycleTrackingStateFacade);
        expect(state.nutritionError()).toBe('CYCLE_TRACKING.NUTRITION_SUMMARY_LOAD_ERROR');
        expect(facade.isLoadingNutritionSummary()).toBe(false);
        initializeFacade();
        expect(state.nutritionError()).toBeNull();
        expect(facade.nutritionSummary()).toEqual(createNutritionSummary());
    });
});

function withNutritionConsent(profile: CycleResponse): CycleResponse {
    const purposes = [CYCLE_CONSENT_PURPOSE_CYCLE_TRACKING, CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS] as const;
    return {
        ...profile,
        consents: purposes.map(purpose => ({
            id: entityId<'cycle-consent'>(`${profile.id}-consent-${String(purpose)}`),
            purpose,
            grantedAtUtc: utcInstant('2026-04-01T00:00:00Z'),
            isActive: true,
        })),
    };
}

describe('CycleTrackingFacade fertility validation', () => {
    it.each([TEMPERATURE_MIN - 1, TEMPERATURE_MAX + 1, Number.NaN, Number.POSITIVE_INFINITY])(
        'rejects invalid temperature %s before sending a day',
        async temperature => {
            initializeFacade();
            setValidDayForm();
            facade.dayModel.update(value => ({ ...value, basalBodyTemperatureCelsius: temperature }));
            expect(facade.dayForm.basalBodyTemperatureCelsius().invalid()).toBe(true);
            await submit(facade.dayForm);
            expect(cyclesService.upsertDay).not.toHaveBeenCalled();
        },
    );

    it.each([null, TEMPERATURE_MIN, TEMPERATURE_MAX])('accepts optional and boundary temperatures %s', async temperature => {
        initializeFacade();
        setValidDayForm();
        facade.dayModel.update(value => ({ ...value, basalBodyTemperatureCelsius: temperature }));
        expect(facade.dayForm.basalBodyTemperatureCelsius().invalid()).toBe(false);
        await submit(facade.dayForm);
        expect(cyclesService.upsertDay).toHaveBeenCalledOnce();
    });

    it('rejects overlong fluid and sends a corrected trimmed boundary', async () => {
        initializeFacade();
        setValidDayForm();
        facade.dayModel.update(value => ({ ...value, cervicalFluid: 'x'.repeat(CERVICAL_LIMIT + 1) }));
        await submit(facade.dayForm);
        expect(cyclesService.upsertDay).not.toHaveBeenCalled();
        facade.dayModel.update(value => ({ ...value, cervicalFluid: `  ${'x'.repeat(CERVICAL_LIMIT)}  ` }));
        await submit(facade.dayForm);
        expect(cyclesService.upsertDay).toHaveBeenCalledOnce();
        expect(cyclesService.upsertDay.mock.calls[0]?.[1].fertilitySignal?.cervicalFluid).toBe('x'.repeat(CERVICAL_LIMIT));
    });
});

describe('CycleTrackingFacade loading recovery', () => {
    it('keeps the current nutrition summary when retry is requested while healthy', () => {
        initializeFacade();
        const summary = facade.nutritionSummary();
        expect(summary).not.toBeNull();
        const previousReads = cyclesService.getNutritionSummary.mock.calls.length;

        facade.retryNutritionSummary();
        TestBed.tick();

        expect(cyclesService.getNutritionSummary).toHaveBeenCalledTimes(previousReads);
        expect(facade.nutritionSummary()).toEqual(summary);
    });

    it('exposes failed initial loading and recovers on a new request', () => {
        cyclesService.getCurrent.mockReturnValueOnce(throwError(() => new Error('unavailable')));
        initializeFacade();
        expect(facade.loadError()).toBe('CYCLE_TRACKING.LOAD_FAILED');
        expect(facade.isLoading()).toBe(false);
        expect(facade.cycle()).toBeNull();
        initializeFacade();
        expect(facade.loadError()).toBeNull();
        expect(facade.cycle()?.id).toBe('cycle-1');
    });

    it('retains the loaded profile and nutrition summary on reload failure', () => {
        initializeFacade();
        const cycle = facade.cycle();
        const nutrition = facade.nutritionSummary();
        cyclesService.getCurrent.mockReturnValueOnce(throwError(() => new Error('unavailable')));
        initializeFacade();
        expect(facade.loadError()).toBe('CYCLE_TRACKING.LOAD_FAILED');
        expect(facade.cycle()).toEqual(cycle);
        expect(facade.nutritionSummary()).toEqual(nutrition);
    });

    it('ignores duplicate loading while the initial request is pending', () => {
        const pending = new Subject<CycleResponse | null>();
        cyclesService.getCurrent.mockReturnValue(pending);
        initializeFacade();
        initializeFacade();
        expect(cyclesService.getCurrent).toHaveBeenCalledOnce();
        pending.next(null);
        pending.complete();
        expect(facade.isLoading()).toBe(false);
        expect(facade.loadError()).toBeNull();
        expect(facade.cycle()).toBeNull();
    });
});

describe('CycleTrackingFacade nutrition range', () => {
    it('requests a supported recent nutrition period for an older profile', () => {
        vi.useFakeTimers();
        try {
            vi.setSystemTime(new Date('2026-10-02T12:00:00'));
            localDay.set(new Date());
            cyclesService.getCurrent.mockReturnValue(of({ ...createCycleResponse(), trackingStartDate: calendarDate('2025-09-30') }));
            initializeFacade();
            expect(cyclesService.getNutritionSummary).toHaveBeenCalledWith('2025-10-02', '2026-10-02');
            expect(facade.nutritionSummary()).not.toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it('waits until the first local tracking day before requesting nutrition history', () => {
        const trackingStartDate = calendarDate('2026-10-03T00:00:00Z');
        const firstTrackingDay = '2026-10-03';
        const profile: CycleResponse = { ...createCycleResponse(), trackingStartDate };
        const currentRequest = { method: 'GET', url: `${environment.apiUrls.cycles}/current` };
        const summaryRequest = (request: HttpRequest<unknown>): boolean =>
            request.method === 'GET' && request.url === `${currentRequest.url}/nutrition-summary`;
        const transport = TestBed.runInInjectionContext(() => new CyclesService());
        cyclesService.getCurrent.mockImplementation(() => transport.getCurrent());
        cyclesService.getNutritionSummary.mockImplementation((dateFrom, dateTo) => transport.getNutritionSummary(dateFrom, dateTo));
        const http = TestBed.inject(HttpTestingController);
        vi.useFakeTimers({ toFake: ['Date'] });

        try {
            vi.setSystemTime(new Date('2026-10-02T23:50:00'));
            localDay.set(new Date());
            initializeFacade();
            http.expectOne(currentRequest).flush(profile);

            expect(facade.cycle()?.trackingStartDate).toBe(trackingStartDate);
            http.expectNone(summaryRequest, 'no nutrition period exists before tracking starts');
            expect(facade.nutritionSummary()).toBeNull();
            expect(facade.isLoadingNutritionSummary()).toBe(false);

            vi.setSystemTime(new Date('2026-10-03T00:15:00'));
            localDay.set(new Date());
            initializeFacade();
            http.expectOne(currentRequest).flush(profile);
            TestBed.tick();
            const summary = http.expectOne(summaryRequest);
            expect(summary.request.params.get('dateFrom')).toBe(firstTrackingDay);
            expect(summary.request.params.get('dateTo')).toBe(firstTrackingDay);
            expect(summary.request.params.get('timeZoneId')).toBe(new Intl.DateTimeFormat().resolvedOptions().timeZone);
            summary.flush({
                dateFrom: trackingStartDate,
                dateTo: trackingStartDate,
                loggedCycleDays: 0,
                daysWithMeals: 0,
                bleedingDays: 0,
                averageCaloriesOnBleedingDays: 0,
                averageCaloriesOnNonBleedingCycleDays: 0,
                averageFiberOnBleedingDays: 0,
                averageFiberOnNonBleedingCycleDays: 0,
                averagePainImpactOnDaysWithMeals: 0,
                hasEnoughNutritionData: false,
                consentRequired: true,
            } satisfies CycleNutritionSummary);
            expect(facade.nutritionSummary()).toMatchObject({ consentRequired: true, loggedCycleDays: 0 });
            http.verify();
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('CycleTrackingFacade current cycle', () => {
    it('loads current cycle on initialize', () => {
        initializeFacade();

        expect(cyclesService.getCurrent).toHaveBeenCalledTimes(1);
        expect(facade.cycle()?.id).toBe('cycle-1');
        expect(cyclesService.getNutritionSummary).toHaveBeenCalledTimes(1);
        expect(facade.nutritionSummary()?.loggedCycleDays).toBe(LOGGED_CYCLE_DAYS);
    });

    it('creates a new cycle from form values', async () => {
        facade.startCycleModel.set({
            trackingStartDate: calendarDate('2026-04-03'),
            mode: CYCLE_TRACKING_MODE_PERIOD_TRACKING,
            averageCycleLength: null,
            averagePeriodLength: null,
            lutealLength: null,
            isRegular: true,
            showFertilityEstimates: false,
            discreetNotifications: false,
            goal: 0,
            reproductiveState: 0,
            hideFromDashboard: false,
            cycleTrackingConsentGranted: true,
            nutritionInsightsConsentGranted: true,
            fertilitySignalsConsentGranted: false,
        });

        facade.startCycle();

        expect(cyclesService.create).toHaveBeenCalledWith({
            trackingStartDate: calendarDate('2026-04-03'),
            mode: CYCLE_TRACKING_MODE_PERIOD_TRACKING,
            isRegular: true,
            isOnboardingComplete: true,
            showFertilityEstimates: false,
            discreetNotifications: false,
            goal: 0,
            reproductiveState: 0,
            hideFromDashboard: false,
            cycleTrackingConsentGranted: true,
            nutritionInsightsConsentGranted: true,
            fertilitySignalsConsentGranted: false,
        });
        await vi.waitFor(() => {
            expect(facade.cycle()?.id).toBe('cycle-2');
        });
    });

    it('submits the start cycle form through Signal Forms submission', async () => {
        facade.startCycleModel.update(value => ({
            ...value,
            trackingStartDate: calendarDate('2026-04-03'),
            cycleTrackingConsentGranted: true,
        }));

        const success = await submit(facade.startCycleForm);

        expect(success).toBe(true);
        expect(cyclesService.create).toHaveBeenCalledOnce();
    });

    it('marks the required tracking start date as touched and skips creation when it is blank', () => {
        facade.startCycleModel.update(value => ({ ...value, trackingStartDate: '', cycleTrackingConsentGranted: true }));

        facade.startCycle();

        expect(cyclesService.create).not.toHaveBeenCalled();
        const startDate = facade.startCycleForm.trackingStartDate();
        expect(startDate.touched()).toBe(true);
        expect(startDate.errors()).toContainEqual(expect.objectContaining({ kind: 'required' }));
    });
});

describe('CycleTrackingFacade creation recovery', () => {
    it.each(['2026-02-30', '2026-05-02'])('rejects a malformed or future tracking date %s before creating a journal', async date => {
        localDay.set(new Date('2026-05-01T00:00:00'));
        facade.startCycleModel.update(model => ({ ...model, trackingStartDate: date, cycleTrackingConsentGranted: true }));
        expect(await submit(facade.startCycleForm)).toBe(false);
        expect(facade.startCycleForm.trackingStartDate().invalid()).toBe(true);
        expect(cyclesService.create).not.toHaveBeenCalled();
    });

    it('keeps entered preferences after a creation failure and clears the error on retry', async () => {
        facade.startCycleModel.update(value => ({
            ...value,
            trackingStartDate: calendarDate('2026-04-03'),
            cycleTrackingConsentGranted: true,
            nutritionInsightsConsentGranted: true,
            fertilitySignalsConsentGranted: true,
        }));
        const entered = facade.startCycleModel();
        const created = createCycleResponse();
        cyclesService.create.mockReturnValueOnce(throwError(() => new Error('unavailable'))).mockReturnValueOnce(of(created));

        await submit(facade.startCycleForm);

        expect(facade.createError()).toBe('CYCLE_TRACKING.CREATE_CYCLE_FAILED');
        expect(facade.startCycleModel()).toEqual(entered);
        expect(facade.cycle()).toBeNull();
        expect(facade.isSavingCycle()).toBe(false);
        expect(cyclesService.getNutritionSummary).not.toHaveBeenCalled();

        await submit(facade.startCycleForm);

        expect(cyclesService.create).toHaveBeenCalledTimes(2);
        expect(cyclesService.create.mock.calls[1]).toEqual(cyclesService.create.mock.calls[0]);
        expect(facade.createError()).toBeNull();
        expect(facade.cycle()).toEqual(created);
        expect(facade.startCycleModel()).toMatchObject({
            cycleTrackingConsentGranted: false,
            nutritionInsightsConsentGranted: false,
            fertilitySignalsConsentGranted: false,
        });
        expect(facade.isSavingCycle()).toBe(false);
    });

    it('ignores repeated creation while the first request is pending', async () => {
        const pending = new Subject<CycleResponse>();
        cyclesService.create.mockReturnValue(pending);
        facade.startCycleModel.update(value => ({ ...value, cycleTrackingConsentGranted: true }));

        facade.startCycle();
        facade.startCycle();

        expect(cyclesService.create).toHaveBeenCalledOnce();
        expect(facade.isSavingCycle()).toBe(true);
        initializeFacade();
        expect(cyclesService.getCurrent).not.toHaveBeenCalled();
        pending.next(createCycleResponse());
        pending.complete();
        await vi.waitFor(() => {
            expect(facade.isSavingCycle()).toBe(false);
        });
        expect(facade.createError()).toBeNull();
        expect(facade.cycle()?.id).toBe('cycle-1');
    });
});

describe('CycleTrackingFacade day saving', () => {
    it('upserts a day and merges it into the current profile', async () => {
        initializeFacade();
        setValidDayForm();

        facade.saveDay();

        const payload = requiredItem(cyclesService.upsertDay.mock.calls, 0)[1];
        expect(cyclesService.upsertDay).toHaveBeenCalledWith('cycle-1', expect.any(Object));
        expect(payload.date).toBe('2026-04-02');
        expect(payload.bleeding).toEqual({
            type: BLEEDING_TYPE_BLEEDING,
            flow: CYCLE_FLOW_MEDIUM,
            painImpact: 5,
            clearNotes: false,
        });
        expect(payload.notes).toBe('note');
        expect(payload.clearNotes).toBe(false);
        expect(payload.symptoms).toContainEqual({ category: 0, intensity: 5, tags: [], note: null, clearNote: false });
        expect(payload.symptoms).toContainEqual({ category: 1, intensity: 3, tags: [], note: null, clearNote: false });
        expect(payload.symptoms).toContainEqual({ category: 3, intensity: 6, tags: [], note: null, clearNote: false });
        expect(payload.fertilitySignal).toEqual({
            basalBodyTemperatureCelsius: 36.62,
            ovulationTestResult: OVULATION_TEST_RESULT_POSITIVE,
            cervicalFluid: 'egg white',
            hadSex: true,
            notes: undefined,
            clearNotes: false,
        });
        await vi.waitFor(() => {
            expect(facade.bleedingEntries()).toHaveLength(1);
        });
        expect(requiredItem(facade.bleedingEntries(), 0).id).toBe('bleeding-1');
        expect(facade.daySaveRevision()).toBe(1);
        expect(cyclesService.getNutritionSummary).toHaveBeenCalledTimes(2);
    });

    it('submits the day form through Signal Forms submission', async () => {
        initializeFacade();
        setValidDayForm();

        const success = await submit(facade.dayForm);

        expect(success).toBe(true);
        expect(cyclesService.upsertDay).toHaveBeenCalledOnce();
    });

    it('does not save a day when current cycle is missing', () => {
        facade.saveDay();

        expect(cyclesService.upsertDay).not.toHaveBeenCalled();
    });
});

describe('CycleTrackingFacade day save recovery', () => {
    it('retains a rejected draft and allows an unchanged retry', async () => {
        initializeFacade();
        setValidDayForm();
        const draft = facade.dayModel();
        cyclesService.upsertDay.mockReturnValueOnce(throwError(() => new Error('unavailable')));
        await submit(facade.dayForm);
        expect(facade.dayModel()).toEqual(draft);
        expect(facade.isSavingDay()).toBe(false);
        expect(facade.daySaveRevision()).toBe(0);
        expect(facade.dayError()).toBe('CYCLE_TRACKING.SAVE_DAY_FAILED');
        await submit(facade.dayForm);
        expect(cyclesService.upsertDay).toHaveBeenCalledTimes(2);
        expect(facade.daySaveRevision()).toBe(1);
        expect(facade.dayError()).toBeNull();
    });

    it('locks the draft against duplicate saves, cancellation and editing while pending', async () => {
        initializeFacade();
        setValidDayForm();
        const pending = new Subject<CycleLogDay>();
        cyclesService.upsertDay.mockReturnValue(pending);
        const draft = facade.dayModel();
        facade.saveDay();
        expect(facade.dayForm.notes().disabled()).toBe(true);
        facade.saveDay();
        facade.cancelDayEdit();
        facade.editDay('2026-04-01');
        expect(cyclesService.upsertDay).toHaveBeenCalledOnce();
        expect(facade.dayModel()).toEqual(draft);
        pending.error(new Error('unavailable'));
        await vi.waitFor(() => {
            expect(facade.isSavingDay()).toBe(false);
        });
    });

    it('retains a saved day when refreshing predictions fails and retries the read without another write', async () => {
        initializeFacade();
        setValidDayForm();
        cyclesService.getCurrent.mockReturnValueOnce(throwError(() => new Error('refresh unavailable')));
        await submit(facade.dayForm);
        expect(facade.bleedingEntries()).toHaveLength(1);
        expect(facade.isSavingDay()).toBe(false);
        expect(facade.daySaveRevision()).toBe(1);
        expect(facade.dayError()).toBeNull();
        expect(facade.loadError()).toBe('CYCLE_TRACKING.DAY_SAVED_REFRESH_FAILED');

        cyclesService.getCurrent.mockReturnValueOnce(
            of({ ...createCycleResponse(), bleedingEntries: createCycleLogDay().bleedingEntries }),
        );
        initializeFacade();
        expect(facade.bleedingEntries()).toHaveLength(1);
        expect(facade.loadError()).toBeNull();
        expect(facade.daySaveRevision()).toBe(1);
        expect(cyclesService.upsertDay).toHaveBeenCalledOnce();
    });

    it('recognizes the HTTP client empty fallback as a failed refresh after saving', async () => {
        initializeFacade();
        setValidDayForm();
        cyclesService.getCurrent.mockReturnValueOnce(of(null));
        await submit(facade.dayForm);
        expect(facade.bleedingEntries()).toHaveLength(1);
        expect(facade.dayError()).toBeNull();
        expect(facade.loadError()).toBe('CYCLE_TRACKING.DAY_SAVED_REFRESH_FAILED');
        expect(facade.daySaveRevision()).toBe(1);
        expect(facade.isSavingDay()).toBe(false);
    });
});

describe('CycleTrackingFacade day note validation', () => {
    it('retains an oversized day draft without saving through either entrypoint', async () => {
        initializeFacade();
        setValidDayForm();
        const notes = 'я'.repeat(NOTE_LIMIT + 1);
        facade.dayModel.update(value => ({ ...value, notes }));
        await submit(facade.dayForm);
        facade.saveDay();
        expect(cyclesService.upsertDay).not.toHaveBeenCalled();
        expect(facade.dayForm.notes().invalid()).toBe(true);
        expect(facade.dayForm.notes().touched()).toBe(true);
        expect(facade.dayModel().notes).toBe(notes);
        expect(facade.daySaveRevision()).toBe(0);
    });

    it.each([
        ['Cyrillic limit', 'я'.repeat(NOTE_LIMIT)],
        ['outer Unicode whitespace', `\u0085 ${'я'.repeat(NOTE_LIMIT)} \u0085`],
        ['emoji limit', '🙂'.repeat(EMOJI_NOTE_LIMIT)],
        ['whitespace only', ' '.repeat(NOTE_LIMIT + 1)],
    ])('saves a server-valid %s day note', async (_label, notes) => {
        initializeFacade();
        setValidDayForm();
        facade.dayModel.update(value => ({ ...value, notes }));
        await submit(facade.dayForm);
        expect(cyclesService.upsertDay).toHaveBeenCalledOnce();
    });

    it('allows correcting a rejected day note and saving once', async () => {
        initializeFacade();
        setValidDayForm();
        facade.dayModel.update(value => ({ ...value, notes: `${'🙂'.repeat(EMOJI_NOTE_LIMIT)}x` }));
        await submit(facade.dayForm);
        expect(cyclesService.upsertDay).not.toHaveBeenCalled();
        facade.dayModel.update(value => ({ ...value, notes: 'corrected day note' }));
        await submit(facade.dayForm);
        expect(cyclesService.upsertDay).toHaveBeenCalledOnce();
        expect(cyclesService.upsertDay).toHaveBeenCalledWith('cycle-1', expect.objectContaining({ notes: 'corrected day note' }));
    });
});

describe('CycleTrackingFacade duration validation', () => {
    it.each(['averageCycleLength', 'averagePeriodLength', 'lutealLength'] as const)(
        'rejects fractional %s when starting tracking',
        async field => {
            facade.startCycleModel.update(model => ({
                ...model,
                cycleTrackingConsentGranted: true,
                [field]: (model[field] ?? 0) + FRACTIONAL_DAY,
            }));
            expect(await submit(facade.startCycleForm)).toBe(false);
            expect(cyclesService.create).not.toHaveBeenCalled();
        },
    );
});

describe('CycleTrackingFacade settings cancellation', () => {
    it('discards every cancelled preference and clears validation and request feedback', () => {
        initializeFacade();
        const saved = facade.settingsModel();
        facade.settingsModel.update(model => ({
            ...model,
            averageCycleLength: null,
            isRegular: !model.isRegular,
            hideFromDashboard: !model.hideFromDashboard,
        }));
        facade.settingsForm.averageCycleLength().markAsTouched();
        facade.settingsError.set('CYCLE_TRACKING.SAVE_SETTINGS_FAILED');
        facade.cancelSettingsEdit();
        expect(facade.settingsModel()).toEqual(saved);
        expect(facade.settingsForm.averageCycleLength().touched()).toBe(false);
        expect(facade.settingsForm().invalid()).toBe(false);
        expect(facade.settingsError()).toBeNull();
        expect(cyclesService.updateSettings).not.toHaveBeenCalled();
        expect(cyclesService.updateConsent).not.toHaveBeenCalled();
    });

    it('does not discard a draft while saving settings', () => {
        initializeFacade();
        facade.settingsModel.update(model => ({ ...model, averageCycleLength: 30 }));
        const draft = facade.settingsModel();
        facade.isSavingSettings.set(true);
        facade.cancelSettingsEdit();
        expect(facade.settingsModel()).toEqual(draft);
    });

    it('resets to the newest persisted settings after a later draft is cancelled', async () => {
        initializeFacade();
        const persisted = { ...createCycleResponse(), averageCycleLength: 30 };
        cyclesService.updateSettings.mockReturnValue(of(persisted));
        facade.settingsModel.update(model => ({ ...model, averageCycleLength: persisted.averageCycleLength }));
        await submit(facade.settingsForm);
        facade.settingsModel.update(model => ({ ...model, averageCycleLength: null }));
        facade.cancelSettingsEdit();
        expect(facade.settingsModel().averageCycleLength).toBe(persisted.averageCycleLength);
    });
});

describe('CycleTrackingFacade settings operations', () => {
    it('disables the form until the settings request completes', async () => {
        initializeFacade();
        const persisted = { ...createCycleResponse(), averageCycleLength: 30 };
        facade.settingsForm.averageCycleLength().value.set(persisted.averageCycleLength);
        const pending = new Subject<CycleResponse>();
        cyclesService.updateSettings.mockReturnValue(pending);
        const saving = submit(facade.settingsForm);
        expect(facade.settingsForm().disabled()).toBe(true);
        pending.next(persisted);
        pending.complete();
        await saving;
        expect(facade.settingsForm().disabled()).toBe(false);
    });

    it('saves preferences without changing consents', async () => {
        initializeFacade();
        const persisted = { ...createCycleResponse(), averageCycleLength: 30, isRegular: true, hideFromDashboard: true };
        cyclesService.updateSettings.mockReturnValue(of(persisted));
        facade.settingsModel.update(model => ({ ...model, averageCycleLength: 30, isRegular: true, hideFromDashboard: true }));
        await submit(facade.settingsForm);
        expect(cyclesService.updateSettings).toHaveBeenCalledExactlyOnceWith(persisted.id, facade.settingsModel());
        expect(cyclesService.updateConsent).not.toHaveBeenCalled();
        expect(facade.cycle()).toEqual(persisted);
        expect(facade.settingsSaveRevision()).toBe(1);
        expect(facade.settingsError()).toBeNull();
    });
});

describe('CycleTrackingFacade settings saving', () => {
    it.each(['averageCycleLength', 'averagePeriodLength', 'lutealLength'] as const)(
        'rejects fractional and empty %s before sending settings',
        async field => {
            initializeFacade();
            const original = facade.settingsModel()[field] ?? 0;
            for (const value of [original + FRACTIONAL_DAY, null]) {
                facade.settingsModel.update(model => ({ ...model, [field]: value }));
                expect(await submit(facade.settingsForm)).toBe(false);
                expect(facade.settingsForm[field]().invalid()).toBe(true);
            }
            expect(cyclesService.updateSettings).not.toHaveBeenCalled();
            expect(facade.settingsSaveRevision()).toBe(0);
        },
    );

    it('retains the draft and permits an unchanged retry after a failed save', async () => {
        initializeFacade();
        facade.settingsModel.update(model => ({ ...model, averageCycleLength: 30 }));
        const draft = facade.settingsModel();
        cyclesService.updateSettings.mockReturnValueOnce(throwError(() => new Error('unavailable')));
        await submit(facade.settingsForm);
        expect(facade.settingsError()).toBe('CYCLE_TRACKING.SAVE_SETTINGS_FAILED');
        expect(facade.settingsModel()).toEqual(draft);
        expect(facade.settingsSaveRevision()).toBe(0);
        expect(facade.isSavingSettings()).toBe(false);
        expect(facade.settingsForm().invalid()).toBe(false);
        await submit(facade.settingsForm);
        expect(cyclesService.updateSettings).toHaveBeenCalledTimes(2);
        expect(facade.settingsError()).toBeNull();
        expect(facade.settingsSaveRevision()).toBe(1);
    });

    it('publishes successful completion for an unchanged settings form without writing', async () => {
        initializeFacade();

        const success = await submit(facade.settingsForm);

        expect(success).toBe(true);
        expect(cyclesService.updateSettings).not.toHaveBeenCalled();
        expect(cyclesService.updateConsent).not.toHaveBeenCalled();
        expect(facade.settingsSaveRevision()).toBe(1);
    });
});

describe('CycleTrackingFacade period start recovery', () => {
    it('retains records on failure and updates them on retry', () => {
        initializeFacade();
        const original = facade.cycle();
        cyclesService.confirmPeriodStart.mockReturnValueOnce(throwError(() => new Error('unavailable')));
        facade.confirmPeriodStart('2026-04-02');
        expect(facade.cycle()).toBe(original);
        expect(facade.periodStartError()).toBe('CYCLE_TRACKING.CONFIRM_PERIOD_START_FAILED');
        expect(facade.confirmingPeriodStartDate()).toBeNull();
        const confirmed = { ...createCycleResponse(), predictions: null };
        cyclesService.confirmPeriodStart.mockReturnValueOnce(of(confirmed));
        facade.confirmPeriodStart('2026-04-02');
        expect(facade.periodStartError()).toBeNull();
        expect(facade.cycle()).toEqual(confirmed);
        expect(cyclesService.confirmPeriodStart).toHaveBeenCalledTimes(2);
    });

    it('prevents duplicate confirmation and conflicting day actions until completion', () => {
        initializeFacade();
        setValidDayForm();
        const pending = new Subject<CycleResponse>();
        cyclesService.confirmPeriodStart.mockReturnValue(pending);
        facade.confirmPeriodStart('2026-04-02T00:00:00.000Z');
        facade.confirmPeriodStart('2026-04-02');
        facade.clearDay('2026-04-02');
        facade.saveDay();
        expect(cyclesService.confirmPeriodStart).toHaveBeenCalledExactlyOnceWith('cycle-1', '2026-04-02');
        expect(cyclesService.clearDay).not.toHaveBeenCalled();
        expect(cyclesService.upsertDay).not.toHaveBeenCalled();
        expect(facade.isEpisodeBusy()).toBe(true);
        pending.next(createCycleResponse());
        pending.complete();
        expect(facade.confirmingPeriodStartDate()).toBeNull();
        expect(facade.isEpisodeBusy()).toBe(false);
    });
});

it('rejects unparseable journal action dates and accepts normalized calendar dates', () => {
    const profile = createCycleResponse();
    cyclesService.getCurrent.mockReturnValue(of(profile));
    initializeFacade();

    facade.clearDay('not-a-calendar-date');
    facade.confirmPeriodStart('not-a-calendar-date');

    expect(cyclesService.clearDay).not.toHaveBeenCalled();
    expect(cyclesService.confirmPeriodStart).not.toHaveBeenCalled();
    expect(facade.cycle()).toBe(profile);
    expect(facade.isDayMutationPending()).toBe(false);

    facade.clearDay('2026-04-02T00:00:00.000Z');
    facade.confirmPeriodStart('2026-04-02');

    expect(cyclesService.clearDay).toHaveBeenCalledExactlyOnceWith(profile.id, '2026-04-02');
    expect(cyclesService.confirmPeriodStart).toHaveBeenCalledExactlyOnceWith(profile.id, '2026-04-02');
});

describe('CycleTrackingFacade day clear recovery', () => {
    it('refreshes episode history and predictions after clearing a day', () => {
        initializeFacade();
        cyclesService.getCurrent.mockReturnValue(of({ ...createCycleResponse(), menstrualEpisodes: [], predictions: null }));

        facade.clearDay('2026-04-02');

        expect(cyclesService.getCurrent).toHaveBeenCalledTimes(2);
        expect(facade.cycle()?.menstrualEpisodes).toEqual([]);
        expect(facade.cycle()?.predictions).toBeNull();
    });

    it('keeps mutation guards active until the cleared profile has refreshed', () => {
        initializeFacade();
        setValidDayForm();
        const refreshed = new Subject<CycleResponse | null>();
        cyclesService.getCurrent.mockReturnValue(refreshed);

        facade.clearDay('2026-04-02');
        facade.clearDay('2026-04-02');
        facade.saveDay();

        expect(facade.clearingDayDate()).toBe('2026-04-02');
        expect(cyclesService.clearDay).toHaveBeenCalledOnce();
        expect(cyclesService.upsertDay).not.toHaveBeenCalled();
        refreshed.next({ ...createCycleResponse(), menstrualEpisodes: [], predictions: null });
        refreshed.complete();
        expect(facade.clearingDayDate()).toBeNull();
    });

    it('offers a read retry when the day was cleared but refreshing failed', () => {
        initializeFacade();
        cyclesService.getCurrent.mockReturnValueOnce(throwError(() => new Error('unavailable')));

        facade.clearDay('2026-04-02');

        expect(facade.bleedingEntries()).toEqual([]);
        expect(facade.dayClearError()).toBeNull();
        expect(facade.loadError()).toBe('CYCLE_TRACKING.DAY_CLEARED_REFRESH_FAILED');
        expect(facade.clearingDayDate()).toBeNull();
        cyclesService.getCurrent.mockReturnValue(
            of({ ...createCycleResponse(), bleedingEntries: [], menstrualEpisodes: [], predictions: null }),
        );
        initializeFacade();
        expect(facade.loadError()).toBeNull();
        expect(facade.cycle()?.menstrualEpisodes).toEqual([]);
        expect(cyclesService.clearDay).toHaveBeenCalledOnce();
    });

    it('retains all records on failed clear and removes them only after a successful retry', () => {
        cyclesService.getCurrent.mockReturnValue(
            of({ ...createCycleResponse(), dayNotes: [{ date: calendarDate('2026-04-02'), notes: 'saved note' }] }),
        );
        initializeFacade();
        const original = facade.cycle();
        cyclesService.clearDay.mockReturnValueOnce(throwError(() => new Error('unavailable')));
        facade.clearDay('2026-04-02');
        expect(facade.dayClearError()).toBe('CYCLE_TRACKING.CLEAR_DAY_FAILED');
        expect(facade.cycle()).toEqual(original);
        expect(facade.clearingDayDate()).toBeNull();
        facade.clearDay('2026-04-02');
        expect(cyclesService.clearDay).toHaveBeenCalledTimes(2);
        expect(facade.dayClearError()).toBeNull();
        expect(facade.cycle()?.dayNotes).toEqual([]);
    });

    it('prevents duplicate clear, save and edit operations while clearing', () => {
        initializeFacade();
        setValidDayForm();
        const draft = facade.dayModel();
        const pending = new Subject<void>();
        cyclesService.clearDay.mockReturnValue(pending);
        facade.clearDay('2026-04-02');
        facade.clearDay('2026-04-02');
        facade.saveDay();
        facade.editDay('2026-04-01');
        expect(cyclesService.clearDay).toHaveBeenCalledOnce();
        expect(cyclesService.upsertDay).not.toHaveBeenCalled();
        expect(facade.dayModel()).toEqual(draft);
        pending.next();
        pending.complete();
        expect(facade.clearingDayDate()).toBeNull();
    });
});

describe('CycleTrackingFacade day editing', () => {
    it('discards unsaved day changes when editing is cancelled', () => {
        facade.dayModel.update(value => ({ ...value, nausea: SEVERE_SYMPTOM_INTENSITY, notes: 'unsaved' }));

        facade.cancelDayEdit();

        expect(facade.dayModel().nausea).toBe(0);
        expect(facade.dayModel().notes).toBeNull();
        expect(facade.editingDayDate()).toBeNull();
    });

    it('clears a day and removes its logs from current profile', () => {
        cyclesService.getCurrent.mockReturnValue(
            of({
                ...createCycleResponse(),
                bleedingEntries: [createBleedingEntry('bleeding-1', '2026-04-02T00:00:00.000Z')],
                symptoms: [
                    {
                        id: entityId<'cycle-symptom-entry'>('symptom-1'),
                        cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                        date: calendarDate('2026-04-02T00:00:00.000Z'),
                        category: 0,
                        intensity: 5,
                        tags: [],
                        note: null,
                    },
                ],
                fertilitySignals: [
                    {
                        id: entityId<'fertility-signal'>('signal-1'),
                        cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                        date: calendarDate('2026-04-02T00:00:00.000Z'),
                        basalBodyTemperatureCelsius: 36.62,
                        ovulationTestResult: OVULATION_TEST_RESULT_POSITIVE,
                        cervicalFluid: 'egg white',
                        hadSex: true,
                        notes: null,
                    },
                ],
            }),
        );
        initializeFacade();

        facade.clearDay('2026-04-02T00:00:00.000Z');
        TestBed.tick();

        expect(cyclesService.clearDay).toHaveBeenCalledWith('cycle-1', '2026-04-02');
        expect(facade.bleedingEntries()).toEqual([]);
        expect(facade.symptoms()).toEqual([]);
        expect(facade.fertilitySignals()).toEqual([]);
        expect(cyclesService.getNutritionSummary).toHaveBeenCalledTimes(2);
    });
});

describe('CycleTrackingFacade day form editing', () => {
    it('loads an existing day into the day form for editing', () => {
        cyclesService.getCurrent.mockReturnValue(
            of({
                ...createCycleResponse(),
                bleedingEntries: [createBleedingEntry('bleeding-1', '2026-04-02T00:00:00.000Z')],
                symptoms: [
                    {
                        id: entityId<'cycle-symptom-entry'>('symptom-1'),
                        cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                        date: calendarDate('2026-04-02T00:00:00.000Z'),
                        category: 1,
                        intensity: 4,
                        tags: [],
                        note: null,
                    },
                ],
                fertilitySignals: [
                    {
                        id: entityId<'fertility-signal'>('signal-1'),
                        cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                        date: calendarDate('2026-04-02T00:00:00.000Z'),
                        basalBodyTemperatureCelsius: 36.62,
                        ovulationTestResult: OVULATION_TEST_RESULT_POSITIVE,
                        cervicalFluid: 'egg white',
                        hadSex: true,
                        notes: null,
                    },
                ],
            }),
        );
        initializeFacade();

        facade.editDay('2026-04-02T00:00:00.000Z');

        expect(facade.editingDayDate()).toBe('2026-04-02T00:00:00.000Z');
        expect(facade.dayModel()).toMatchObject({
            date: calendarDate('2026-04-02'),
            isBleeding: true,
            pain: 5,
            mood: 4,
            basalBodyTemperatureCelsius: 36.62,
            ovulationTestResult: OVULATION_TEST_RESULT_POSITIVE,
            cervicalFluid: 'egg white',
            hadSex: true,
            notes: 'note',
        });
    });
});

describe('CycleTrackingFacade bleeding editing', () => {
    it('requests scoped bleeding removal when editing a day with bleeding turned off', async () => {
        const date = '2026-04-02T00:00:00.000Z';
        cyclesService.getCurrent.mockReturnValue(
            of({
                ...createCycleResponse(),
                bleedingEntries: [createBleedingEntry('bleeding-1', date)],
            }),
        );
        cyclesService.upsertDay.mockReturnValue(
            of({
                cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                date: calendarDate(date),
                bleedingEntries: [],
                symptoms: [],
                fertilitySignal: null,
            }),
        );
        initializeFacade();
        facade.editDay(date);
        facade.dayModel.update(value => ({ ...value, isBleeding: false }));

        facade.saveDay();

        expect(requiredItem(cyclesService.upsertDay.mock.calls, 0)[1]).toMatchObject({
            bleeding: null,
            clearBleeding: true,
        });
        await vi.waitFor(() => {
            expect(facade.bleedingEntries()).toEqual([]);
        });
    });
});

describe('CycleTrackingFacade fertility editing', () => {
    it('requests scoped fertility removal and preserves other day observations', async () => {
        const date = '2026-04-02T00:00:00.000Z';
        const bleeding = createBleedingEntry('bleeding-1', date);
        const symptom = {
            id: entityId<'cycle-symptom-entry'>('symptom-1'),
            cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
            date: calendarDate(date),
            category: 1 as const,
            intensity: 4,
            tags: [],
            note: null,
        };
        cyclesService.getCurrent.mockReturnValue(
            of({
                ...createCycleResponse(),
                bleedingEntries: [bleeding],
                symptoms: [symptom],
                fertilitySignals: [
                    {
                        id: entityId<'fertility-signal'>('signal-1'),
                        cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                        date: calendarDate(date),
                        basalBodyTemperatureCelsius: 36.62,
                        ovulationTestResult: OVULATION_TEST_RESULT_POSITIVE,
                        cervicalFluid: 'egg white',
                        hadSex: true,
                        notes: null,
                    },
                ],
            }),
        );
        cyclesService.upsertDay.mockReturnValue(
            of({
                cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                date: calendarDate(date),
                bleedingEntries: [bleeding],
                symptoms: [symptom],
                fertilitySignal: null,
            }),
        );
        initializeFacade();
        facade.editDay(date);
        facade.dayModel.update(value => ({
            ...value,
            basalBodyTemperatureCelsius: null,
            ovulationTestResult: null,
            cervicalFluid: null,
            hadSex: false,
        }));

        facade.saveDay();

        expect(requiredItem(cyclesService.upsertDay.mock.calls, 0)[1]).toMatchObject({
            fertilitySignal: null,
            clearFertilitySignal: true,
        });
        await vi.waitFor(() => {
            expect(facade.fertilitySignals()).toEqual([]);
        });
        expect(facade.bleedingEntries()).toEqual([bleeding]);
        expect(facade.symptoms()).toEqual([symptom]);
    });
});

describe('CycleTrackingFacade symptom tags', () => {
    it('keeps tags only for the same day and category while removing a different symptom', () => {
        const date = '2026-04-02T00:00:00.000Z';
        cyclesService.getCurrent.mockReturnValue(
            of({
                ...createCycleResponse(),
                symptoms: [
                    {
                        id: entityId<'cycle-symptom-entry'>('symptom-1'),
                        cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                        date: calendarDate(date),
                        category: 1,
                        intensity: 5,
                        tags: [],
                    },
                    {
                        id: entityId<'cycle-symptom-entry'>('symptom-2'),
                        cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                        date: calendarDate(date),
                        category: 2,
                        intensity: 4,
                        tags: ['morning'],
                    },
                    {
                        id: entityId<'cycle-symptom-entry'>('other-day'),
                        cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                        date: calendarDate('2026-04-01'),
                        category: 2,
                        intensity: 3,
                        tags: ['evening'],
                    },
                ],
            }),
        );
        initializeFacade();
        facade.editDay(date);
        facade.dayModel.update(value => ({ ...value, mood: 0 }));

        facade.saveDay();

        const payload = requiredItem(cyclesService.upsertDay.mock.calls, 0)[1];
        expect(payload.clearSymptomCategories).toEqual([1]);
        expect(payload.symptoms).toContainEqual(expect.objectContaining({ category: 2, intensity: 4, tags: ['morning'] }));
    });
});

describe('CycleTrackingFacade symptom values', () => {
    it('clamps symptom values before saving a day', () => {
        initializeFacade();
        facade.dayModel.set({
            date: calendarDate('2026-04-02'),
            isBleeding: true,
            bleedingType: BLEEDING_TYPE_BLEEDING,
            flow: CYCLE_FLOW_MEDIUM,
            pain: -1,
            mood: 99,
            energy: Number.NaN,
            sleepQuality: 6,
            appetite: 0,
            craving: 0,
            bloating: 2,
            headache: 4,
            skin: 0,
            stool: 0,
            nausea: 0,
            libido: 2,
            basalBodyTemperatureCelsius: null,
            ovulationTestResult: null,
            cervicalFluid: null,
            hadSex: false,
            notes: null,
        });

        facade.saveDay();

        const payload = requiredItem(cyclesService.upsertDay.mock.calls, 0)[1];
        expect(payload.bleeding?.painImpact).toBe(0);
        expect(payload.symptoms).toContainEqual({ category: 1, intensity: 10, tags: [], note: null, clearNote: false });
        expect(payload.symptoms).not.toContainEqual(expect.objectContaining({ category: 2 }));
        expect(payload.clearSymptomCategories).toEqual([]);
    });

    it('saves the additional symptom categories supported by the API', () => {
        initializeFacade();
        setValidDayForm();
        facade.dayModel.update(value => ({ ...value, skin: 6, nausea: 9 }));

        facade.saveDay();

        const payload = requiredItem(cyclesService.upsertDay.mock.calls, 0)[1];
        expect(payload.symptoms).toContainEqual({ category: 8, intensity: 6, tags: [], note: null, clearNote: false });
        expect(payload.symptoms).toContainEqual({ category: 10, intensity: 9, tags: [], note: null, clearNote: false });
    });
});

describe('CycleTrackingFacade factors', () => {
    it('upserts a factor and replaces current cycle state', () => {
        initializeFacade();
        facade.factorModel.set({
            type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
            startDate: calendarDate('2026-04-01'),
            endDate: null,
            notes: 'pill',
        });

        void facade.submitFactorAsync();

        expect(cyclesService.upsertFactor).toHaveBeenCalledWith('cycle-1', {
            type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
            startDate: calendarDate('2026-04-01'),
            endDate: null,
            notes: 'pill',
            clearNotes: false,
        });
        expect(facade.factors()).toHaveLength(1);
        expect(requiredItem(facade.factors(), 0).id).toBe('factor-1');
    });

    it('submits the factor form through Signal Forms submission', async () => {
        initializeFacade();
        facade.factorModel.update(value => ({
            ...value,
            startDate: calendarDate('2026-04-01'),
        }));

        const success = await facade.submitFactorAsync();

        expect(success).toBe(true);
        expect(cyclesService.upsertFactor).toHaveBeenCalledOnce();
    });

    it('does not save a factor when current cycle is missing', () => {
        void facade.submitFactorAsync();

        expect(cyclesService.upsertFactor).not.toHaveBeenCalled();
    });

    it('loads a factor into the factor form for editing', () => {
        initializeFacade();

        facade.editFactor(entityId<'cycle-factor'>('factor-1'));

        expect(facade.editingFactorId()).toBe('factor-1');
        expect(facade.factorModel()).toEqual({
            type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
            startDate: calendarDate('2026-04-01'),
            endDate: null,
            notes: 'pill',
        });
    });

    it('ends an active factor today', () => {
        initializeFacade();

        facade.endFactorToday(entityId<'cycle-factor'>('factor-1'));

        const payload = requiredItem(cyclesService.upsertFactor.mock.calls, 0)[1];
        expect(cyclesService.upsertFactor).toHaveBeenCalledWith('cycle-1', payload);
        expect(payload).toMatchObject({
            factorId: 'factor-1',
            type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
            startDate: '2026-04-01',
            notes: 'pill',
            clearNotes: false,
        });
        expect(typeof payload.endDate).toBe('string');
    });
});

describe('CycleTrackingFacade factor draft note validation', () => {
    it('rejects an oversized edited note without losing the draft or sending a request', async () => {
        initializeFacade();
        facade.editFactor(entityId<'cycle-factor'>('factor-1'));
        const notes = 'я'.repeat(NOTE_LIMIT + 1);
        facade.factorModel.update(value => ({ ...value, notes }));
        await facade.submitFactorAsync();
        expect(facade.factorForm.notes().invalid()).toBe(true);
        expect(facade.factorForm.notes().touched()).toBe(true);
        expect(cyclesService.upsertFactor).not.toHaveBeenCalled();
        expect(facade.factorModel().notes).toBe(notes);
        expect(facade.editingFactorId()).toBe('factor-1');
    });

    it.each([
        ['limit', 'a'.repeat(NOTE_LIMIT)],
        ['trimmed limit', `  ${'я'.repeat(NOTE_LIMIT)}  `],
        ['Unicode whitespace at the limit', `\u0085${'я'.repeat(NOTE_LIMIT)}\u0085`],
        ['empty whitespace', ' '.repeat(NOTE_LIMIT + 1)],
        ['emoji limit', '🙂'.repeat(EMOJI_NOTE_LIMIT)],
    ])('accepts %s notes that the server accepts', async (_label, notes) => {
        initializeFacade();
        facade.factorModel.update(value => ({ ...value, notes }));
        expect(facade.factorForm.notes().invalid()).toBe(false);
        await facade.submitFactorAsync();
        expect(cyclesService.upsertFactor).toHaveBeenCalledOnce();
    });

    it('allows correcting a rejected draft and then saves once', async () => {
        initializeFacade();
        facade.factorModel.update(value => ({ ...value, notes: `${'🙂'.repeat(EMOJI_NOTE_LIMIT)}x` }));
        await facade.submitFactorAsync();
        expect(cyclesService.upsertFactor).not.toHaveBeenCalled();
        facade.factorModel.update(value => ({ ...value, notes: 'valid note' }));
        await facade.submitFactorAsync();
        expect(cyclesService.upsertFactor).toHaveBeenCalledOnce();
        expect(cyclesService.upsertFactor).toHaveBeenCalledWith('cycle-1', expect.objectContaining({ notes: 'valid note' }));
    });
});

describe('CycleTrackingFacade factor drafts', () => {
    it('sends the selected id when changing the start date', async () => {
        initializeFacade();
        facade.editFactor(entityId<'cycle-factor'>('factor-1'));
        facade.factorModel.update(value => ({ ...value, startDate: calendarDate('2026-04-02') }));
        await facade.submitFactorAsync();
        expect(cyclesService.upsertFactor).toHaveBeenCalledWith(
            'cycle-1',
            expect.objectContaining({ factorId: 'factor-1', startDate: '2026-04-02' }),
        );
    });

    it('retains the draft and explains an identity conflict', async () => {
        initializeFacade();
        facade.editFactor(entityId<'cycle-factor'>('factor-1'));
        facade.factorModel.update(value => ({ ...value, startDate: calendarDate('2026-04-02'), notes: 'draft' }));
        cyclesService.upsertFactor.mockReturnValue(throwError(() => ({ error: { error: 'Cycle.FactorIdentityConflict' } })));
        await facade.submitFactorAsync();
        expect(facade.factorError()).toBe('CYCLE_TRACKING.FACTOR_IDENTITY_CONFLICT');
        expect(facade.editingFactorId()).toBe('factor-1');
        expect(facade.factorModel().notes).toBe('draft');
    });

    it('discards a cancelled draft and resets field interaction state', () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-04-03T12:00:00'));
        localDay.set(new Date());
        onTestFinished(() => {
            vi.useRealTimers();
        });
        initializeFacade();
        facade.editFactor(entityId<'cycle-factor'>('factor-1'));
        facade.factorModel.update(value => ({ ...value, notes: 'cancelled', startDate: calendarDate('2026-04-02') }));
        facade.factorForm().markAsTouched();

        facade.cancelFactorEdit();

        expect(facade.editingFactorId()).toBeNull();
        expect(facade.factorModel().notes).toBeNull();
        expect(facade.factorModel().startDate).toBe('2026-04-03');
        expect(facade.factorForm().touched()).toBe(false);
        expect(cyclesService.upsertFactor).not.toHaveBeenCalled();
    });

    it('clears an existing note when the editor is emptied', async () => {
        initializeFacade();
        facade.editFactor(entityId<'cycle-factor'>('factor-1'));
        facade.factorModel.update(value => ({ ...value, notes: '   ' }));

        await facade.submitFactorAsync();

        expect(cyclesService.upsertFactor).toHaveBeenCalledWith('cycle-1', expect.objectContaining({ clearNotes: true }));
    });

    it('resets the new-factor form after a successful save', async () => {
        initializeFacade();
        facade.factorModel.update(value => ({ ...value, notes: 'saved note' }));

        await facade.submitFactorAsync();

        expect(facade.factorModel().notes).toBeNull();
        expect(facade.editingFactorId()).toBeNull();
    });

    it('rejects an end date before the start date without sending a request', async () => {
        initializeFacade();
        facade.factorModel.update(value => ({ ...value, startDate: calendarDate('2026-04-02'), endDate: calendarDate('2026-04-01') }));

        expect(facade.factorForm().invalid()).toBe(true);
        expect(await facade.submitFactorAsync()).toBe(false);
        expect(cyclesService.upsertFactor).not.toHaveBeenCalled();
    });
});

describe('CycleTrackingFacade factor save lifecycle', () => {
    it('retains a failed draft and resolves submission so the user can retry', async () => {
        initializeFacade();
        facade.editFactor(entityId<'cycle-factor'>('factor-1'));
        facade.factorModel.update(value => ({ ...value, notes: 'retry note' }));
        cyclesService.upsertFactor.mockReturnValueOnce(throwError(() => new Error('offline')));

        await expect(facade.submitFactorAsync()).resolves.toBe(true);

        expect(facade.isSavingFactor()).toBe(false);
        expect(facade.editingFactorId()).toBe('factor-1');
        expect(facade.factorModel().notes).toBe('retry note');
        expect(facade.factorError()).toBe('CYCLE_TRACKING.SAVE_FACTOR_FAILED');
        await facade.submitFactorAsync();
        expect(cyclesService.upsertFactor).toHaveBeenCalledTimes(2);
        expect(facade.factorError()).toBeNull();
    });

    it('keeps the pending editor stable and prevents overlapping saves', async () => {
        initializeFacade();
        facade.editFactor(entityId<'cycle-factor'>('factor-1'));
        const pending = new Subject<CycleResponse>();
        cyclesService.upsertFactor.mockReturnValue(pending);
        const submission = facade.submitFactorAsync();

        facade.cancelFactorEdit();
        facade.editFactor(entityId<'cycle-factor'>('missing-factor'));
        void facade.submitFactorAsync();

        expect(facade.editingFactorId()).toBe('factor-1');
        expect(facade.factorForm.notes().disabled()).toBe(true);
        expect(cyclesService.upsertFactor).toHaveBeenCalledOnce();
        pending.next(createCycleResponse());
        pending.complete();
        await submission;
    });
});

describe('CycleTrackingFacade ending factors', () => {
    it('does not send an invalid end date for a factor starting tomorrow', async () => {
        const now = new Date();
        const tomorrow = formatDateInputValue(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
        const cycle = createCycleResponse();
        cyclesService.getCurrent.mockReturnValue(
            of({ ...cycle, factors: [{ ...requiredItem(cycle.factors, 0), startDate: calendarDate(tomorrow) }] }),
        );
        initializeFacade();
        await facade.endFactorTodayAsync(entityId<'cycle-factor'>('factor-1'));
        expect(cyclesService.upsertFactor).not.toHaveBeenCalled();
        expect(facade.factorError()).toBeNull();
    });

    it('does not repeat ending a factor that already ends today', async () => {
        const cycle = createCycleResponse();
        cyclesService.getCurrent.mockReturnValue(
            of({ ...cycle, factors: [{ ...requiredItem(cycle.factors, 0), endDate: calendarDate(formatDateInputValue(new Date())) }] }),
        );
        initializeFacade();
        await facade.endFactorTodayAsync(entityId<'cycle-factor'>('factor-1'));
        expect(cyclesService.upsertFactor).not.toHaveBeenCalled();
    });

    it('shows a recoverable error and leaves the factor unchanged when ending fails', async () => {
        initializeFacade();
        cyclesService.upsertFactor.mockReturnValueOnce(throwError(() => new Error('offline')));

        await facade.endFactorTodayAsync(entityId<'cycle-factor'>('factor-1'));

        expect(facade.factorError()).toBe('CYCLE_TRACKING.END_FACTOR_FAILED');
        expect(requiredItem(facade.factors(), 0).endDate).toBeNull();
        expect(facade.isSavingFactor()).toBe(false);
        await facade.endFactorTodayAsync(entityId<'cycle-factor'>('factor-1'));
        expect(cyclesService.upsertFactor).toHaveBeenCalledTimes(2);
        expect(facade.factorError()).toBeNull();
    });

    it('protects the editor and prevents saving while a factor is being ended', async () => {
        initializeFacade();
        facade.editFactor(entityId<'cycle-factor'>('factor-1'));
        const pending = new Subject<CycleResponse>();
        cyclesService.upsertFactor.mockReturnValue(pending);
        const ending = facade.endFactorTodayAsync(entityId<'cycle-factor'>('factor-1'));

        facade.cancelFactorEdit();
        void facade.submitFactorAsync();

        expect(facade.editingFactorId()).toBe('factor-1');
        expect(facade.factorForm.notes().disabled()).toBe(true);
        expect(cyclesService.upsertFactor).toHaveBeenCalledOnce();
        pending.next(createCycleResponse());
        pending.complete();
        await ending;
        expect(facade.editingFactorId()).toBeNull();
        expect(facade.factorModel().notes).toBeNull();
    });

    it('accepts the same start and end day', async () => {
        initializeFacade();
        facade.factorModel.update(value => ({ ...value, startDate: calendarDate('2026-04-01'), endDate: calendarDate('2026-04-01') }));

        expect(facade.factorForm().invalid()).toBe(false);
        await facade.submitFactorAsync();
        expect(cyclesService.upsertFactor).toHaveBeenCalledOnce();
    });

    it('does not clear an existing note through a blank new-factor form', async () => {
        initializeFacade();

        await facade.submitFactorAsync();

        expect(cyclesService.upsertFactor).toHaveBeenCalledWith('cycle-1', expect.objectContaining({ clearNotes: false }));
    });
});

describe('CycleTrackingFacade nutrition after menstrual episode changes', () => {
    const profile = withNutritionConsent(createCycleResponse());
    const episode = requiredItem(profile.menstrualEpisodes, 0);

    beforeEach(() => {
        cyclesService.getCurrent.mockReturnValue(of(profile));
        initializeFacade();
        cyclesService.getNutritionSummary.mockClear();
    });

    it('refreshes nutrition when confirming the start from a day entry', () => {
        cyclesService.confirmPeriodStart.mockReturnValueOnce(of(profile));
        facade.confirmPeriodStart('2026-04-01');
        TestBed.tick();
        expect(cyclesService.getNutritionSummary).toHaveBeenCalledOnce();
    });

    it('refreshes nutrition once for each recorded boundary', async () => {
        const episodes = TestBed.inject(CycleEpisodeFacade);
        const open = { ...episode, endDate: null };
        cyclesService.confirmPeriodStart.mockReturnValueOnce(of({ ...profile, menstrualEpisodes: [open] }));
        cyclesService.updateMenstrualEpisode.mockReturnValueOnce(of(profile));

        expect(await episodes.recordPeriodBoundaryAsync(profile.id, '2026-04-01', null)).toBe(true);
        TestBed.tick();
        expect(cyclesService.getNutritionSummary).toHaveBeenCalledOnce();
        expect(await episodes.recordPeriodBoundaryAsync(profile.id, '2026-04-05', open)).toBe(true);
        TestBed.tick();
        expect(cyclesService.getNutritionSummary).toHaveBeenCalledTimes(2);
    });

    it('hides the old comparison only after a date edit succeeds and applies the refreshed summary', async () => {
        const original = facade.nutritionSummary();
        const refresh = new Subject<CycleNutritionSummary>();
        const updated = { ...episode, endDate: calendarDate('2026-04-06') };
        cyclesService.updateMenstrualEpisode
            .mockReturnValueOnce(throwError(() => new Error('unavailable')))
            .mockReturnValueOnce(of({ ...profile, menstrualEpisodes: [updated] }));
        cyclesService.getNutritionSummary.mockReturnValueOnce(refresh);
        facade.editMenstrualEpisode(episode.id);
        facade.episodeForm.endDate().value.set(updated.endDate);
        await submit(facade.episodeForm);
        TestBed.tick();
        expect(cyclesService.getNutritionSummary).not.toHaveBeenCalled();
        expect(facade.nutritionSummary()).toBe(original);

        await submit(facade.episodeForm);
        TestBed.tick();
        expect(cyclesService.getNutritionSummary).toHaveBeenCalledOnce();
        expect(facade.isLoadingNutritionSummary()).toBe(true);
        expect(facade.nutritionSummary()).toBeNull();
        const latest = { ...createNutritionSummary(), bleedingDays: 3 };
        refresh.next(latest);
        refresh.complete();
        expect(facade.nutritionSummary()).toBe(latest);
    });

    it('supersedes the comparison for an excluded episode when the confirmation is deleted', async () => {
        const pending = new Subject<CycleNutritionSummary>();
        const latest = { ...createNutritionSummary(), hasEnoughNutritionData: false };
        cyclesService.getNutritionSummary.mockReturnValueOnce(pending).mockReturnValueOnce(of(latest));
        cyclesService.updateMenstrualEpisode.mockReturnValueOnce(
            of({ ...profile, menstrualEpisodes: [{ ...episode, excludedFromPredictions: true }] }),
        );
        cyclesService.deleteMenstrualEpisode.mockReturnValueOnce(of({ ...profile, menstrualEpisodes: [] }));
        await facade.toggleMenstrualEpisodePredictionAsync(episode.id);
        TestBed.tick();
        expect(pending.observed).toBe(true);
        await facade.deleteMenstrualEpisodeAsync(episode.id);
        TestBed.tick();
        expect(pending.observed).toBe(false);
        pending.next(createNutritionSummary());
        expect(facade.nutritionSummary()).toBe(latest);
    });

    it('drops the old comparison without requesting another if the response revokes consent', async () => {
        const consents = profile.consents?.filter(consent => consent.purpose !== CYCLE_CONSENT_PURPOSE_NUTRITION_INSIGHTS);
        cyclesService.deleteMenstrualEpisode.mockReturnValueOnce(of({ ...profile, consents, menstrualEpisodes: [] }));
        await facade.deleteMenstrualEpisodeAsync(episode.id);
        TestBed.tick();
        expect(cyclesService.getNutritionSummary).not.toHaveBeenCalled();
        expect(facade.isLoadingNutritionSummary()).toBe(false);
        expect(facade.nutritionSummary()).toBeNull();
    });
});

describe('CycleTrackingFacade menstrual episode drafts', () => {
    it('compares the draft with the calendar dates at opening and forgets it on cancellation', () => {
        initializeFacade();
        const episodes = TestBed.inject(CycleEpisodeFacade);
        const episode = requiredItem(facade.menstrualEpisodes(), 0);
        facade.editMenstrualEpisode(episode.id);
        expect(episodes.hasUnsavedEpisodeChanges()).toBe(false);
        facade.episodeForm.endDate().value.set(null);
        expect(episodes.hasUnsavedEpisodeChanges()).toBe(true);
        facade.episodeForm.endDate().value.set(episode.endDate ?? null);
        expect(episodes.hasUnsavedEpisodeChanges()).toBe(false);
        facade.episodeForm.startDate().value.set(null);
        expect(episodes.hasUnsavedEpisodeChanges()).toBe(true);
        facade.cancelMenstrualEpisodeEdit();
        expect(episodes.hasUnsavedEpisodeChanges()).toBe(false);
    });

    it('handles a failed date save without discarding the draft or persisted episode', async () => {
        initializeFacade();
        facade.editMenstrualEpisode(entityId<'menstrual-episode'>('episode-1'));
        facade.episodeModel.update(value => ({ ...value, startDate: calendarDate('2026-03-31') }));
        const draft = facade.episodeModel();
        const original = facade.cycle();
        cyclesService.updateMenstrualEpisode.mockReturnValueOnce(throwError(() => new Error('unavailable')));

        await expect(submit(facade.episodeForm)).resolves.toBeDefined();

        expect(facade.episodeModel()).toEqual(draft);
        expect(facade.editingEpisodeId()).toBe('episode-1');
        expect(facade.cycle()).toEqual(original);
        expect(facade.isSavingEpisode()).toBe(false);
        expect(facade.episodeError()).toBe('CYCLE_TRACKING.EPISODE_SAVE_FAILED');
        expect(TestBed.inject(CycleEpisodeFacade).hasUnsavedEpisodeChanges()).toBe(true);
        await submit(facade.episodeForm);
        expect(facade.episodeError()).toBeNull();
        expect(facade.editingEpisodeId()).toBeNull();
        expect(TestBed.inject(CycleEpisodeFacade).hasUnsavedEpisodeChanges()).toBe(false);
    });
});

describe('CycleTrackingFacade menstrual episodes', () => {
    it('handles a failed prediction toggle without changing the episode', async () => {
        initializeFacade();
        const original = facade.cycle();
        cyclesService.updateMenstrualEpisode.mockReturnValueOnce(throwError(() => new Error('unavailable')));

        await expect(facade.toggleMenstrualEpisodePredictionAsync(entityId<'menstrual-episode'>('episode-1'))).resolves.toBeUndefined();

        expect(facade.cycle()).toEqual(original);
        expect(facade.excludingEpisodeId()).toBeNull();
        expect(facade.episodeError()).toBe('CYCLE_TRACKING.EPISODE_PREDICTION_FAILED');
        await facade.toggleMenstrualEpisodePredictionAsync(entityId<'menstrual-episode'>('episode-1'));
        expect(facade.episodeError()).toBeNull();
        expect(facade.menstrualEpisodes()[0]?.excludedFromPredictions).toBe(true);
    });

    it('handles a failed deletion without removing the episode', async () => {
        initializeFacade();
        const original = facade.cycle();
        cyclesService.deleteMenstrualEpisode.mockReturnValueOnce(throwError(() => new Error('unavailable')));

        await expect(facade.deleteMenstrualEpisodeAsync(entityId<'menstrual-episode'>('episode-1'))).resolves.toBeUndefined();

        expect(facade.cycle()).toEqual(original);
        expect(facade.deletingEpisodeId()).toBeNull();
        expect(facade.episodeError()).toBe('CYCLE_TRACKING.EPISODE_DELETE_FAILED');
        await facade.deleteMenstrualEpisodeAsync(entityId<'menstrual-episode'>('episode-1'));
        expect(facade.episodeError()).toBeNull();
        expect(facade.menstrualEpisodes()).toEqual([]);
    });

    it('preserves a pending date save and prevents overlapping episode actions', async () => {
        initializeFacade();
        facade.editMenstrualEpisode(entityId<'menstrual-episode'>('episode-1'));
        const draft = facade.episodeModel();
        const pending = new Subject<CycleResponse>();
        cyclesService.updateMenstrualEpisode.mockReturnValue(pending);
        const saved = submit(facade.episodeForm);
        expect(facade.isEpisodeBusy()).toBe(true);
        expect(facade.episodeForm.startDate().disabled()).toBe(true);
        facade.cancelMenstrualEpisodeEdit();
        facade.editMenstrualEpisode(entityId<'menstrual-episode'>('episode-1'));
        await facade.toggleMenstrualEpisodePredictionAsync(entityId<'menstrual-episode'>('episode-1'));
        await facade.deleteMenstrualEpisodeAsync(entityId<'menstrual-episode'>('episode-1'));
        expect(facade.episodeModel()).toEqual(draft);
        expect(facade.editingEpisodeId()).toBe('episode-1');
        expect(cyclesService.updateMenstrualEpisode).toHaveBeenCalledOnce();
        expect(cyclesService.deleteMenstrualEpisode).not.toHaveBeenCalled();
        pending.next(createCycleResponse());
        pending.complete();
        await saved;
        expect(facade.isEpisodeBusy()).toBe(false);
        expect(facade.editingEpisodeId()).toBeNull();
    });
});

describe('CycleTrackingFacade menstrual episode success', () => {
    it('rejects an episode end before its start without sending a request', async () => {
        initializeFacade();
        facade.editMenstrualEpisode(entityId<'menstrual-episode'>('episode-1'));
        facade.episodeModel.update(value => ({ ...value, endDate: calendarDate('2026-03-31') }));

        await submit(facade.episodeForm);

        expect(facade.episodeForm.endDate().errors()).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'dateOrder' })]));
        expect(cyclesService.updateMenstrualEpisode).not.toHaveBeenCalled();
        expect(facade.editingEpisodeId()).toBe('episode-1');
    });

    it.each([null, '2026-04-01', '2026-04-02'])('accepts valid episode end %s', endDate => {
        initializeFacade();
        facade.editMenstrualEpisode(entityId<'menstrual-episode'>('episode-1'));
        facade.episodeModel.update(value => ({ ...value, endDate }));
        expect(facade.episodeForm().invalid()).toBe(false);
    });

    it('toggles prediction exclusion and applies the returned cycle', async () => {
        initializeFacade();

        await facade.toggleMenstrualEpisodePredictionAsync(entityId<'menstrual-episode'>('episode-1'));

        expect(cyclesService.updateMenstrualEpisode).toHaveBeenCalledWith('cycle-1', 'episode-1', {
            startDate: calendarDate('2026-04-01'),
            endDate: calendarDate('2026-04-05'),
            excludedFromPredictions: true,
        });
        expect(facade.menstrualEpisodes()[0]?.excludedFromPredictions).toBe(true);
    });

    it('deletes a confirmed episode and applies the returned cycle', async () => {
        initializeFacade();

        await facade.deleteMenstrualEpisodeAsync(entityId<'menstrual-episode'>('episode-1'));

        expect(cyclesService.deleteMenstrualEpisode).toHaveBeenCalledWith('cycle-1', 'episode-1');
        expect(facade.menstrualEpisodes()).toEqual([]);
    });
});

describe('CycleTrackingFacade day ordering', () => {
    it('replaces existing entries by returned date', async () => {
        cyclesService.getCurrent.mockReturnValue(
            of({
                ...createCycleResponse(),
                bleedingEntries: [
                    createBleedingEntry('old-entry', '2026-04-02T00:00:00.000Z'),
                    createBleedingEntry('later-entry', '2026-04-03T00:00:00.000Z'),
                ],
                symptoms: [],
                predictions: null,
            }),
        );
        initializeFacade();
        facade.dayModel.update(value => ({ ...value, date: calendarDate('2026-04-02'), isBleeding: true }));

        facade.saveDay();

        await vi.waitFor(() => {
            expect(facade.bleedingEntries().map(entry => entry.id)).toEqual(['later-entry', 'bleeding-1']);
        });
    });
});

describe('CycleTrackingFacade persisted optional state', () => {
    it('clears every public health projection when loading an absent record', () => {
        const profile = createCycleResponse();
        const day = createCycleLogDay();
        const recorded: CycleResponse = {
            ...profile,
            bleedingEntries: day.bleedingEntries,
            symptoms: day.symptoms,
            fertilitySignals: [
                {
                    id: entityId<'fertility-signal'>('signal-1'),
                    cycleProfileId: profile.id,
                    date: day.date,
                    basalBodyTemperatureCelsius: null,
                    ovulationTestResult: OVULATION_TEST_RESULT_POSITIVE,
                    cervicalFluid: null,
                    hadSex: false,
                    notes: null,
                },
            ],
        };
        cyclesService.getCurrent.mockReturnValueOnce(of(recorded)).mockReturnValueOnce(of(null));
        initializeFacade();

        expect(facade.bleedingEntries()).toEqual(recorded.bleedingEntries);
        expect(facade.symptoms()).toEqual(recorded.symptoms);
        expect(facade.factors()).toEqual(recorded.factors);
        expect(facade.fertilitySignals()).toEqual(recorded.fertilitySignals);
        expect(facade.menstrualEpisodes()).toEqual(recorded.menstrualEpisodes);
        expect(facade.predictions()).toEqual(recorded.predictions);

        initializeFacade();

        expect(cyclesService.getCurrent).toHaveBeenCalledTimes(2);
        expect(cyclesService.getNutritionSummary).toHaveBeenCalledOnce();
        expect(facade.cycle()).toBeNull();
        expect(facade.bleedingEntries()).toEqual([]);
        expect(facade.symptoms()).toEqual([]);
        expect(facade.factors()).toEqual([]);
        expect(facade.fertilitySignals()).toEqual([]);
        expect(facade.menstrualEpisodes()).toEqual([]);
        expect(facade.predictions()).toBeNull();
        expect(facade.nutritionSummary()).toBeNull();
    });
});

describe('CycleTrackingFacade optional fields and save lifecycle', () => {
    it('saves an edited episode with an explicit open end after its end date is cleared', async () => {
        const profile = createCycleResponse();
        const episode = profile.menstrualEpisodes?.[0];
        if (episode === undefined) {
            throw new Error('Expected a saved menstrual episode');
        }
        cyclesService.updateMenstrualEpisode.mockReturnValueOnce(of({ ...profile, menstrualEpisodes: [{ ...episode, endDate: null }] }));
        initializeFacade();
        facade.editMenstrualEpisode(episode.id);
        facade.episodeForm.endDate().value.set(null);

        await submit(facade.episodeForm);

        expect(cyclesService.updateMenstrualEpisode).toHaveBeenCalledExactlyOnceWith(profile.id, episode.id, {
            startDate: calendarDate('2026-04-01'),
            endDate: null,
        });
        expect(facade.menstrualEpisodes()[0]?.endDate).toBeNull();
        expect(facade.editingEpisodeId()).toBeNull();
        expect(facade.episodeError()).toBeNull();
    });

    it('ends an existing factor without supplying a note or a clear-note instruction', async () => {
        const profile = createCycleResponse();
        const factor = { ...requiredItem(profile.factors, 0), notes: null };
        const today = calendarDate(formatDateInputValue(new Date()));
        cyclesService.getCurrent.mockReturnValueOnce(of({ ...profile, factors: [factor] }));
        cyclesService.upsertFactor.mockReturnValueOnce(of({ ...profile, factors: [{ ...factor, endDate: today }] }));
        initializeFacade();

        await facade.endFactorTodayAsync(factor.id);

        expect(cyclesService.upsertFactor).toHaveBeenCalledExactlyOnceWith(profile.id, {
            factorId: factor.id,
            type: factor.type,
            startDate: calendarDate('2026-04-01'),
            endDate: today,
            clearNotes: false,
        });
        expect(facade.factors()).toEqual([{ ...factor, endDate: today }]);
        expect(facade.factorError()).toBeNull();
    });

    it('keeps the submitted settings draft when cancellation arrives during a pending save', async () => {
        const persisted = createCycleResponse();
        const pending = new Subject<CycleResponse>();
        const nextDuration = 29;
        cyclesService.updateSettings.mockReturnValueOnce(pending);
        initializeFacade();
        facade.settingsForm.averageCycleLength().value.set(nextDuration);
        const draft = facade.settingsModel();
        const saving = submit(facade.settingsForm);

        expect(facade.isSavingSettings()).toBe(true);
        facade.cancelSettingsEdit();
        expect(facade.settingsModel()).toEqual(draft);
        expect(facade.cycle()?.averageCycleLength).toBe(persisted.averageCycleLength);

        pending.next({ ...persisted, averageCycleLength: nextDuration });
        pending.complete();
        await saving;

        expect(facade.cycle()?.averageCycleLength).toBe(nextDuration);
        expect(facade.settingsSaveRevision()).toBe(1);
        expect(facade.isSavingSettings()).toBe(false);
    });
});

function createCycleResponse(): CycleResponse {
    return {
        id: entityId<'cycle-profile'>('cycle-1'),
        userId: entityId<'user'>('user-1'),
        mode: CYCLE_TRACKING_MODE_PERIOD_TRACKING,
        goal: 0,
        reproductiveState: 0,
        hideFromDashboard: false,
        confidence: 1,
        trackingStartDate: calendarDate('2026-04-01T00:00:00Z'),
        averageCycleLength: 28,
        averagePeriodLength: 5,
        lutealLength: 14,
        isRegular: true,
        isOnboardingComplete: true,
        showFertilityEstimates: true,
        discreetNotifications: true,
        bleedingEntries: [],
        symptoms: [],
        factors: [
            {
                id: entityId<'cycle-factor'>('factor-1'),
                cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
                startDate: calendarDate('2026-04-01T00:00:00.000Z'),
                endDate: null,
                notes: 'pill',
            },
        ],
        fertilitySignals: [],
        menstrualEpisodes: [
            {
                id: entityId<'menstrual-episode'>('episode-1'),
                cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                startDate: calendarDate('2026-04-01T00:00:00.000Z'),
                endDate: calendarDate('2026-04-05T00:00:00.000Z'),
                status: 1,
                excludedFromPredictions: false,
            },
        ],
        predictions: {
            nextPeriodStartFrom: calendarDate('2026-04-29T00:00:00Z'),
            nextPeriodStartTo: calendarDate('2026-05-01T00:00:00Z'),
            ovulationFrom: null,
            ovulationTo: null,
            pmsWindowStart: null,
            pmsWindowEnd: null,
            confidence: 'Moderate',
            rationale: 'Based on recent bleeding entries.',
        },
    };
}

function createCycleLogDay(): CycleLogDay {
    return {
        cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
        date: calendarDate('2026-04-02T00:00:00.000Z'),
        bleedingEntries: [createBleedingEntry('bleeding-1', '2026-04-02T00:00:00.000Z')],
        symptoms: [
            {
                id: entityId<'cycle-symptom-entry'>('symptom-1'),
                cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                date: calendarDate('2026-04-02T00:00:00.000Z'),
                category: 0,
                intensity: 5,
                tags: [],
                note: null,
            },
        ],
        fertilitySignal: null,
    };
}

function createNutritionSummary(): CycleNutritionSummary {
    return {
        dateFrom: calendarDate('2026-04-01T00:00:00.000Z'),
        dateTo: calendarDate('2026-04-30T23:59:59.999Z'),
        loggedCycleDays: LOGGED_CYCLE_DAYS,
        daysWithMeals: 3,
        bleedingDays: 2,
        averageCaloriesOnBleedingDays: 2100,
        averageCaloriesOnNonBleedingCycleDays: 1800,
        averageFiberOnBleedingDays: 18,
        averageFiberOnNonBleedingCycleDays: 28,
        averagePainImpactOnDaysWithMeals: 6,
        hasEnoughNutritionData: true,
    };
}

function createBleedingEntry(id: string, date: string): CycleLogDay['bleedingEntries'][number] {
    return {
        id: entityId<'bleeding-entry'>(id),
        cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
        date: calendarDate(date),
        type: BLEEDING_TYPE_BLEEDING,
        flow: CYCLE_FLOW_MEDIUM,
        painImpact: 5,
        notes: 'note',
    };
}

function setValidDayForm(): void {
    facade.dayModel.set({
        date: calendarDate('2026-04-02'),
        isBleeding: true,
        bleedingType: BLEEDING_TYPE_BLEEDING,
        flow: CYCLE_FLOW_MEDIUM,
        pain: 5,
        mood: 3,
        energy: 4,
        sleepQuality: 6,
        appetite: 0,
        craving: 0,
        bloating: 1,
        headache: 2,
        skin: 0,
        stool: 0,
        nausea: 0,
        libido: 2,
        basalBodyTemperatureCelsius: 36.62,
        ovulationTestResult: OVULATION_TEST_RESULT_POSITIVE,
        cervicalFluid: 'egg white',
        hadSex: true,
        notes: 'note',
    });
}

it('cancels initial loading when the facade scope is destroyed and ignores a late response', () => {
    const pending = new Subject<CycleResponse | null>();
    const cancelled = vi.fn();
    cyclesService.getCurrent.mockReturnValue(pending.pipe(finalize(cancelled)));
    initializeFacade();
    expect(facade.isLoading()).toBe(true);

    TestBed.resetTestingModule();
    pending.next(createCycleResponse());

    expect(cancelled).toHaveBeenCalledOnce();
    expect(facade.isLoading()).toBe(false);
    expect(facade.cycle()).toBeNull();
});

it('keeps the displayed note when removing the old bleeding record that held it', async () => {
    const date = calendarDate('2026-04-02');
    const bleeding = createBleedingEntry('bleeding-1', date);
    const cycle = { ...createCycleResponse(), bleedingEntries: [bleeding] };
    cyclesService.getCurrent.mockReturnValue(of(cycle));
    cyclesService.upsertDay.mockReturnValue(
        of({ cycleProfileId: cycle.id, date, bleedingEntries: [], symptoms: [], fertilitySignal: null, notes: bleeding.notes }),
    );
    initializeFacade();
    facade.editDay(date);
    facade.dayModel.update(value => ({ ...value, isBleeding: false }));
    facade.saveDay();
    await vi.waitFor(() => {
        expect(facade.daySaveRevision()).toBe(1);
    });
    expect(cyclesService.upsertDay).toHaveBeenCalledWith(
        cycle.id,
        expect.objectContaining({ clearBleeding: true, clearNotes: false, notes: bleeding.notes }),
    );
    expect(facade.cycle()?.dayNotes).toEqual([{ date, notes: bleeding.notes }]);
});

describe('Cycle day notes without clinical entries', () => {
    it('sends a notes-only day, restores it for editing and explicitly clears it', async () => {
        cyclesService.upsertDay.mockReturnValue(
            of({
                cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                date: calendarDate('2026-04-02'),
                bleedingEntries: [],
                symptoms: [],
                fertilitySignal: null,
                notes: 'Quiet day',
            }),
        );
        initializeFacade();
        facade.dayModel.update(value => ({ ...value, date: calendarDate('2026-04-02'), notes: '  Quiet day  ' }));
        facade.saveDay();
        await vi.waitFor(() => {
            expect(facade.daySaveRevision()).toBe(1);
        });
        expect(cyclesService.upsertDay).toHaveBeenCalledWith(
            'cycle-1',
            expect.objectContaining({
                notes: 'Quiet day',
                clearNotes: false,
                bleeding: null,
                symptoms: [],
                fertilitySignal: null,
            }),
        );
        facade.editDay('2026-04-02');
        expect(facade.dayModel().notes).toBe('Quiet day');
        cyclesService.upsertDay.mockReturnValue(
            of({
                cycleProfileId: entityId<'cycle-profile'>('cycle-1'),
                date: calendarDate('2026-04-02'),
                bleedingEntries: [],
                symptoms: [],
                fertilitySignal: null,
                notes: null,
            }),
        );
        facade.dayModel.update(value => ({ ...value, notes: '' }));
        facade.saveDay();
        await vi.waitFor(() => {
            expect(facade.daySaveRevision()).toBe(2);
        });
        expect(cyclesService.upsertDay).toHaveBeenLastCalledWith(
            'cycle-1',
            expect.objectContaining({ notes: undefined, clearNotes: true }),
        );
        expect(facade.cycle()?.dayNotes).toEqual([]);
    });
    it('loads a persisted note and removes it when clearing the day', () => {
        cyclesService.getCurrent.mockReturnValue(
            of({ ...createCycleResponse(), dayNotes: [{ date: calendarDate('2026-04-02'), notes: 'Persisted' }] }),
        );
        initializeFacade();
        facade.editDay('2026-04-02');
        expect(facade.dayModel().notes).toBe('Persisted');
        facade.clearDay('2026-04-02');
        expect(facade.cycle()?.dayNotes).toEqual([]);
    });
});

function initializeFacade(): void {
    facade.initialize();
    TestBed.tick();
}

describe('Cycle mutation preconditions', () => {
    it('requests nutrition for the saved time zone', () => {
        calendarUser.set({ timeZoneId: 'Europe/Paris' });
        initializeFacade();
        expect(cyclesService.getNutritionSummary).toHaveBeenCalledWith(expect.any(String), expect.any(String), 'Europe/Paris');
    });
    it('ignores a stale day confirmation once the draft is replaced', () => {
        initializeFacade();
        expect(facade.hasUnsavedDayChanges()).toBe(false);
        const id = createCycleResponse().id;
        facade.beginDayEntry(id);
        const date = calendarDate('2026-04-02');
        facade.dayModel.update(model => ({ ...model, notes: 'old', date }));
        const confirm = facade.requestDayChange(date);
        expect(confirm).not.toBeNull();
        facade.beginDayEntry(id);
        facade.dayModel.update(model => ({ ...model, notes: 'new', date }));
        confirm?.(true);
        expect(facade.dayModel().notes).toBe('new');
    });
    it('blocks duplicate creation and prevents new edits during a profile write', async () => {
        initializeFacade();
        facade.startCycleModel.update(value => ({ ...value, cycleTrackingConsentGranted: true }));
        await submit(facade.startCycleForm);
        expect(cyclesService.create).not.toHaveBeenCalled();
        const factor = TestBed.inject(CycleFactorFacade);
        factor.editFactor(entityId<'cycle-factor'>('absent'));
        expect(facade.editingFactorId()).toBeNull();
        TestBed.inject(CycleTrackingStateFacade).isSavingDay.set(true);
        factor.addFactor();
        expect(factor.isFactorEditorVisible()).toBe(false);
        await submit(facade.settingsForm);
        expect(cyclesService.updateSettings).not.toHaveBeenCalled();
    });
    it('refuses foreign, missing and already closed period actions', async () => {
        initializeFacade();
        const episodes = TestBed.inject(CycleEpisodeFacade);
        const current = requiredItem(facade.menstrualEpisodes(), 0);
        const absent = { ...current, id: entityId<'menstrual-episode'>('absent') };
        const id = current.cycleProfileId;
        const date = '2026-04-06';
        expect(await episodes.recordPeriodBoundaryAsync(entityId<'cycle-profile'>('other'), date, null)).toBe(false);
        expect(await episodes.recordPeriodBoundaryAsync(id, date, absent)).toBe(false);
        expect(await episodes.recordPeriodBoundaryAsync(id, date, current)).toBe(false);
        expect(cyclesService.confirmPeriodStart).not.toHaveBeenCalled();
        expect(cyclesService.updateMenstrualEpisode).not.toHaveBeenCalled();
    });
});
describe('Cycle failures after profile replacement', () => {
    it.each(['save', 'end', 'toggle'])('does not attach an obsolete %s error to the current profile', async action => {
        initializeFacade();
        const result = new Subject<CycleResponse>();
        const id = entityId<'cycle-factor'>('factor-1');
        facade.editFactor(id);
        cyclesService.upsertFactor.mockReturnValueOnce(result);
        cyclesService.updateMenstrualEpisode.mockReturnValueOnce(result);
        const pending =
            action === 'toggle'
                ? facade.toggleMenstrualEpisodePredictionAsync(entityId<'menstrual-episode'>('episode-1'))
                : action === 'end'
                  ? facade.endFactorTodayAsync(id)
                  : facade.submitFactorAsync();
        expect(result.observed).toBe(true);
        result.error(new Error('offline'));
        TestBed.inject(CycleTrackingStateFacade).acceptProfileWrite({ ...createCycleResponse(), id: entityId<'cycle-profile'>('new') });
        await pending;
        expect(facade.factorError()).toBeNull();
        expect(facade.episodeError()).toBeNull();
    });
});
