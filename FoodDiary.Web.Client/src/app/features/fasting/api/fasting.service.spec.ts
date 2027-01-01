import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, type Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../../environments/environment';
import type { FastingCheckInHttpResponse } from '../../../shared/api/sdk/generated/model/fasting-check-in-http-response';
import type { FastingOverviewHttpResponse } from '../../../shared/api/sdk/generated/model/fasting-overview-http-response';
import type { FastingSessionHttpResponsePagedHttpResponse } from '../../../shared/api/sdk/generated/model/fasting-session-http-response-paged-http-response';
import type { FastingSession } from '../../../shared/models/fasting.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import {
    cyclicFastingStart,
    extendedFastingHours,
    extendedFastingStart,
    fastingCycleDays,
    fastingDailyWindow,
    intermittentFastingStart,
} from '../models/fasting-start-intent';
import { FastingService } from './fasting.service';
import { FASTING_API_LIMITS } from './fasting-api.tokens';

const BASE_URL = environment.apiUrls.fasting;
const DEFAULT_HISTORY_PAGE_SIZE = 10;
const CUSTOM_HISTORY_PAGE_SIZE = 7;
const INTERMITTENT_FAST_HOURS = 16;
const EXTENDED_FAST_HOURS = 36;
const CYCLIC_EAT_DAY_FAST_HOURS = 18;
const EXTENSION_HOURS = 12;
const NEXT_CYCLIC_PHASE_SESSION = {
    planType: 'Cyclic',
    protocol: 'Cyclic',
    cyclicFastDays: 2,
    cyclicEatDays: 1,
    cyclicEatDayFastHours: INTERMITTENT_FAST_HOURS,
    cyclicEatDayEatingWindowHours: 8,
    cyclicPhaseDayNumber: 1,
    cyclicPhaseDayTotal: 1,
    occurrenceKind: 'EatDay',
};
const SESSION_RESPONSE = {
    id: entityId<'fasting-session'>('session-1'),
    startedAtUtc: utcInstant('2026-04-12T06:00:00Z'),
    endedAtUtc: null,
    initialPlannedDurationHours: 16,
    addedDurationHours: 0,
    durationRevision: 3,
    plannedDurationHours: 16,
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
    checkInAtUtc: '2026-04-12T10:00:00Z',
    hungerLevel: 2,
    energyLevel: 4,
    moodLevel: 4,
    symptoms: ['weakness'],
    checkInNotes: 'steady',
    checkIns: [],
};

let service: FastingService;
let httpMock: HttpTestingController;

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [FastingService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(FastingService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

function resetTestingModuleWithCustomHistoryLimit(historyPageSize: number): void {
    httpMock.verify();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            FastingService,
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: FASTING_API_LIMITS, useValue: { historyPageSize } },
        ],
    });

    service = TestBed.inject(FastingService);
    httpMock = TestBed.inject(HttpTestingController);
}

describe('FastingService start encoding', () => {
    it('sends the chosen backdated start as a UTC instant', async () => {
        const intent = intermittentFastingStart('Fast16Eat8', fastingDailyWindow(INTERMITTENT_FAST_HOURS));
        const pending = firstValueFrom(service.start(intent, new Date('2026-11-19T00:15:00+03:00')));
        const request = httpMock.expectOne({ method: 'POST', url: `${BASE_URL}/start` });
        expect(request.request.body).toMatchObject({ startedAtUtc: '2026-11-18T21:15:00.000Z' });
        request.flush(SESSION_RESPONSE);
        await expect(pending).resolves.toMatchObject({ id: SESSION_RESPONSE.id });
    });

    it.each([
        [
            intermittentFastingStart('Fast16Eat8', fastingDailyWindow(INTERMITTENT_FAST_HOURS)),
            { planType: 'Intermittent', protocol: 'Fast16Eat8', plannedDurationHours: 16 },
        ],
        [
            extendedFastingStart('Custom', extendedFastingHours(EXTENDED_FAST_HOURS), ''),
            { planType: 'Extended', protocol: 'Custom', plannedDurationHours: 36, notes: '' },
        ],
        [
            cyclicFastingStart(fastingCycleDays(2), fastingCycleDays(1), fastingDailyWindow(CYCLIC_EAT_DAY_FAST_HOURS)),
            { planType: 'Cyclic', cyclicFastDays: 2, cyclicEatDays: 1, cyclicEatDayFastHours: 18, cyclicEatDayEatingWindowHours: 6 },
        ],
    ] as const)('preserves the scalar SDK body for $0.planType', async (intent, expectedBody) => {
        const pending = firstValueFrom(service.start(intent));
        const request = httpMock.expectOne(`${BASE_URL}/start`);
        expect(request.request.method).toBe('POST');
        expect(request.request.body).toEqual(expectedBody);
        request.flush(SESSION_RESPONSE);
        const result = await pending;
        expect(result).toMatchObject({ id: SESSION_RESPONSE.id });
    });

    it('reuses the original key for a lost response, but never offers a replayed start as the current session', async () => {
        vi.useFakeTimers();
        try {
            const intent = intermittentFastingStart('Fast16Eat8', fastingDailyWindow(INTERMITTENT_FAST_HOURS));
            const pending = firstValueFrom(service.start(intent));
            const first = httpMock.expectOne(`${BASE_URL}/start`);
            const key = first.request.headers.get('Idempotency-Key');
            expect(key).toBeTruthy();
            first.flush({ error: 'Idempotency.LeaseLost' }, { status: HttpStatusCode.Conflict, statusText: 'Conflict' });
            await vi.runAllTimersAsync();

            const retry = httpMock.expectOne(`${BASE_URL}/start`);
            expect(retry.request.headers.get('Idempotency-Key')).toBe(key);
            expect(retry.request.body).toEqual(first.request.body);
            retry.flush(SESSION_RESPONSE);
            await expect(pending).resolves.toBeNull();

            const fresh = firstValueFrom(service.start(intent));
            const next = httpMock.expectOne(`${BASE_URL}/start`);
            expect(next.request.headers.get('Idempotency-Key')).toBeTruthy();
            expect(next.request.headers.get('Idempotency-Key')).not.toBe(key);
            next.flush(SESSION_RESPONSE);
            await expect(fresh).resolves.toMatchObject({ id: SESSION_RESPONSE.id });
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('FastingService start notes', () => {
    const notes = 'A note for this fasting plan';

    it.each([
        {
            intent: intermittentFastingStart('Fast16Eat8', fastingDailyWindow(INTERMITTENT_FAST_HOURS), notes),
            expectedBody: { planType: 'Intermittent', protocol: 'Fast16Eat8', plannedDurationHours: INTERMITTENT_FAST_HOURS, notes },
            response: { ...SESSION_RESPONSE, notes },
        },
        {
            intent: cyclicFastingStart(fastingCycleDays(2), fastingCycleDays(1), fastingDailyWindow(CYCLIC_EAT_DAY_FAST_HOURS), notes),
            expectedBody: {
                planType: 'Cyclic',
                cyclicFastDays: 2,
                cyclicEatDays: 1,
                cyclicEatDayFastHours: CYCLIC_EAT_DAY_FAST_HOURS,
                cyclicEatDayEatingWindowHours: 6,
                notes,
            },
            response: {
                ...SESSION_RESPONSE,
                ...NEXT_CYCLIC_PHASE_SESSION,
                initialPlannedDurationHours: 24,
                plannedDurationHours: 24,
                occurrenceKind: 'FastDay',
                cyclicEatDayFastHours: CYCLIC_EAT_DAY_FAST_HOURS,
                cyclicEatDayEatingWindowHours: 6,
                cyclicPhaseDayTotal: 2,
                notes,
            },
        },
    ])('round-trips an explicit note on a $intent.planType plan', async ({ intent, expectedBody, response }) => {
        const saved = firstValueFrom(service.start(intent));
        const request = httpMock.expectOne(`${BASE_URL}/start`);
        expect(request.request.method).toBe('POST');
        expect(request.request.body).toEqual(expectedBody);
        request.flush(response);

        await expect(saved).resolves.toMatchObject({ planType: intent.planType, notes });
    });
});

describe('FastingService overview', () => {
    it('preserves calendar days and counts for the full week independently of paged history', async () => {
        const week = [{ date: '2026-12-31', durationHours: 15.5, sessionCount: 2, completedCount: 1, withCheckInCount: 1 }];
        const pending = firstValueFrom(service.getOverview());
        httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/overview` }).flush({ ...createOverview(), week });
        await expect(pending).resolves.toMatchObject({ week });
    });

    it('should request fasting overview', async () => {
        const overview = createOverview();

        const pending = firstValueFrom(service.getOverview());

        const req = httpMock.expectOne(`${BASE_URL}/overview`);
        expect(req.request.method).toBe('GET');
        req.flush(overview);
        await expect(pending).resolves.toEqual(overview);
    });

    it('propagates a failed overview request', async () => {
        const failed = firstValueFrom(service.getOverview());
        const req = httpMock.expectOne(`${BASE_URL}/overview`);
        req.flush({ message: 'failed' }, { status: HttpStatusCode.InternalServerError, statusText: 'Server Error' });

        await expect(failed).rejects.toMatchObject({ status: HttpStatusCode.InternalServerError });
    });

    it('should rethrow strict overview errors', () => {
        const errorSpy = vi.fn();

        service.getOverviewStrict().subscribe({ error: errorSpy });

        const req = httpMock.expectOne(`${BASE_URL}/overview`);
        req.flush({ message: 'failed' }, { status: HttpStatusCode.InternalServerError, statusText: 'Server Error' });

        expect(errorSpy).toHaveBeenCalledTimes(1);
    });
});

describe('FastingService history', () => {
    it('requests only the linked session when opening a completion notification', async () => {
        const sessionId = entityId<'fasting-session'>('older');
        const pending = firstValueFrom(service.getHistory({ sessionId, page: 1, limit: 1 }));
        const request = httpMock.expectOne(req => req.url === `${BASE_URL}/history`);
        expect(request.request.params.get('sessionId')).toBe(sessionId);
        expect(request.request.params.get('limit')).toBe('1');
        request.flush({ data: [], page: 1, limit: 1, totalPages: 0, totalItems: 0 });
        const loaded = await pending;
        expect(loaded.data).toEqual([]);
    });

    it('propagates history failures instead of reporting an empty final page', () => {
        const next = vi.fn();
        const error = vi.fn();
        service.getHistory({ from: '2026-04-01', to: '2026-04-30', page: 2 }).subscribe({ next, error });
        const request = httpMock.expectOne(candidate => candidate.url === `${BASE_URL}/history`);
        request.flush({}, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Unavailable' });
        expect(next).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledOnce();
    });

    it('should request paged fasting history with query params', async () => {
        const payload = {
            data: [],
            page: 2,
            limit: DEFAULT_HISTORY_PAGE_SIZE,
            totalPages: 3,
            totalItems: 21,
        };

        const pending = firstValueFrom(
            service.getHistory({
                from: '2026-04-01T00:00:00.000Z',
                to: '2026-04-30T23:59:59.000Z',
                page: 2,
                limit: DEFAULT_HISTORY_PAGE_SIZE,
            }),
        );

        const req = httpMock.expectOne(
            request =>
                request.url === `${BASE_URL}/history` &&
                request.params.get('from') === '2026-04-01T00:00:00.000Z' &&
                request.params.get('to') === '2026-04-30T23:59:59.000Z' &&
                request.params.get('page') === '2' &&
                request.params.get('limit') === String(DEFAULT_HISTORY_PAGE_SIZE),
        );
        expect(req.request.method).toBe('GET');
        req.flush(payload);
        await expect(pending).resolves.toEqual(payload);
    });

    it('should use configured default history limit when query limit is omitted', async () => {
        resetTestingModuleWithCustomHistoryLimit(CUSTOM_HISTORY_PAGE_SIZE);

        const pending = firstValueFrom(service.getHistory({ from: '2026-04-01T00:00:00.000Z', to: '2026-04-30T23:59:59.000Z', page: 1 }));

        const req = httpMock.expectOne(
            request => request.url === `${BASE_URL}/history` && request.params.get('limit') === String(CUSTOM_HISTORY_PAGE_SIZE),
        );
        expect(req.request.method).toBe('GET');
        req.flush({ data: [], page: 1, limit: CUSTOM_HISTORY_PAGE_SIZE, totalPages: 0, totalItems: 0 });
        const result = await pending;
        expect(result.limit).toBe(CUSTOM_HISTORY_PAGE_SIZE);
    });
});

describe('FastingService current session', () => {
    it('should send check-in update to current/check-in', async () => {
        const payload = {
            hungerLevel: 2,
            energyLevel: 4,
            moodLevel: 4,
            symptoms: ['weakness'],
            checkInNotes: 'steady',
        };

        const pending = firstValueFrom(service.updateCheckIn(payload, SESSION_RESPONSE.id, 2));

        const req = httpMock.expectOne(request => request.url === `${BASE_URL}/current/check-in`);
        expect(req.request.method).toBe('PUT');
        expect(req.request.params.get('expectedSessionId')).toBe(SESSION_RESPONSE.id);
        expect(req.request.params.get('expectedCheckInCount')).toBe('2');
        expect(req.request.body).toEqual(payload);
        req.flush(SESSION_RESPONSE);
        await expect(pending).resolves.toEqual(SESSION_RESPONSE);
    });

    it('should send reduce target request to current/duration/reduce', async () => {
        const response = {
            ...SESSION_RESPONSE,
            initialPlannedDurationHours: 36,
            addedDurationHours: -8,
            plannedDurationHours: 28,
            protocol: 'Fast36',
            planType: 'Extended',
            occurrenceKind: 'FastDay',
            checkInAtUtc: null,
            hungerLevel: null,
            energyLevel: null,
            moodLevel: null,
            symptoms: [],
            checkInNotes: null,
        };

        const pending = firstValueFrom(service.reduceTarget({ reducedHours: 8 }, SESSION_RESPONSE));

        const req = httpMock.expectOne(request => request.url === `${BASE_URL}/current/duration/reduce`);
        expect(req.request.params.get('expectedSessionId')).toBe(SESSION_RESPONSE.id);
        expect(req.request.params.get('expectedDurationRevision')).toBe(String(SESSION_RESPONSE.durationRevision));
        expect(req.request.method).toBe('PUT');
        expect(req.request.body).toEqual({ reducedHours: 8 });
        req.flush(response);
        await expect(pending).resolves.toEqual(response);
    });
});

describe('FastingService session lifecycle operations', () => {
    it.each([
        {
            action: 'end the fast',
            perform: (): Observable<FastingSession> => service.end(SESSION_RESPONSE),
            path: 'end',
            body: null,
            session: { endedAtUtc: utcInstant('2026-04-12T22:00:00Z'), isCompleted: true, status: 'Completed' },
        },
        {
            action: 'extend the fast',
            perform: (): Observable<FastingSession> => service.extend({ additionalHours: EXTENSION_HOURS }, SESSION_RESPONSE),
            path: 'current/duration',
            body: { additionalHours: EXTENSION_HOURS },
            session: {
                initialPlannedDurationHours: EXTENDED_FAST_HOURS,
                plannedDurationHours: EXTENDED_FAST_HOURS + EXTENSION_HOURS,
                addedDurationHours: EXTENSION_HOURS,
                protocol: 'Fast36',
                planType: 'Extended',
                occurrenceKind: 'FastDay',
            },
        },
        {
            action: 'skip a cyclic day',
            perform: (): Observable<FastingSession> => service.skipCyclicDay(SESSION_RESPONSE.id),
            path: 'current/skip-day',
            body: null,
            session: { ...NEXT_CYCLIC_PHASE_SESSION, id: entityId<'fasting-session'>('first-eating-day') },
        },
        {
            action: 'postpone a cyclic day',
            perform: (): Observable<FastingSession> => service.postponeCyclicDay(SESSION_RESPONSE.id),
            path: 'current/postpone-day',
            body: null,
            session: { ...NEXT_CYCLIC_PHASE_SESSION, id: entityId<'fasting-session'>('deferred-first-eating-day') },
        },
    ] as const)('uses the returned session when asked to $action', async ({ perform, path, body, session }) => {
        const result = firstValueFrom(perform());
        const request = httpMock.expectOne(candidate => candidate.method === 'PUT' && candidate.url === `${BASE_URL}/${path}`);
        expect(request.request.params.get('expectedSessionId')).toBe(SESSION_RESPONSE.id);
        if (path === 'current/duration' || path === 'end') {
            expect(request.request.params.get('expectedDurationRevision')).toBe(String(SESSION_RESPONSE.durationRevision));
        }
        expect(request.request.body).toEqual(body);

        const response = { ...SESSION_RESPONSE, ...session };
        request.flush(response);
        expect(await result).toEqual(response);
    });

    it.each([
        [
            'start',
            (): Observable<FastingSession | null> =>
                service.start(intermittentFastingStart('Fast16Eat8', fastingDailyWindow(INTERMITTENT_FAST_HOURS))),
        ],
        ['end', (): Observable<FastingSession> => service.end(SESSION_RESPONSE)],
        ['current/duration', (): Observable<FastingSession> => service.extend({ additionalHours: EXTENSION_HOURS }, SESSION_RESPONSE)],
        ['current/duration/reduce', (): Observable<FastingSession> => service.reduceTarget({ reducedHours: 1 }, SESSION_RESPONSE)],
        [
            'current/check-in',
            (): Observable<FastingSession> =>
                service.updateCheckIn({ hungerLevel: 2, energyLevel: 2, moodLevel: 2, symptoms: [] }, SESSION_RESPONSE.id, 0),
        ],
        ['current/skip-day', (): Observable<FastingSession> => service.skipCyclicDay(SESSION_RESPONSE.id)],
        ['current/postpone-day', (): Observable<FastingSession> => service.postponeCyclicDay(SESSION_RESPONSE.id)],
    ] as const)('preserves the conflict response for %s so the UI can handle a rejected operation', async (path, perform) => {
        const error = { detail: 'Session changed before the operation completed.' };
        const result = expect(firstValueFrom(perform())).rejects.toMatchObject({ status: HttpStatusCode.Conflict, error });
        httpMock
            .expectOne(candidate => candidate.url === `${BASE_URL}/${path}`)
            .flush(error, { status: HttpStatusCode.Conflict, statusText: 'Conflict' });
        await result;
    });
});

describe('Fasting SDK history metadata', () => {
    it('defaults to the first history page and preserves nested check-in notes and instants', async () => {
        const from = '2026-04-01T00:00:00.000Z';
        const to = '2026-04-30T23:59:59.000Z';
        const pending = firstValueFrom(service.getHistory({ from, to }));
        const lastCheckIn = {
            id: '348d2e5d-4895-4dab-bf39-d3bbea9c1719',
            checkedInAtUtc: '2026-04-12T10:00:00Z',
            hungerLevel: 2,
            energyLevel: 4,
            moodLevel: 4,
            symptoms: ['weakness'],
            notes: 'Light walk before lunch',
        } satisfies FastingCheckInHttpResponse;
        const earlier = { ...lastCheckIn, id: '75a1d51c-1ad6-42ba-b369-cbe7c45cd8fe', checkedInAtUtc: '2026-04-12T08:00:00Z', notes: null };
        const ended = {
            ...SESSION_RESPONSE,
            endedAtUtc: '2026-04-12T22:00:00Z',
            isCompleted: true,
            status: 'Completed',
            checkInNotes: lastCheckIn.notes,
            checkIns: [lastCheckIn, earlier],
        };
        const history = {
            data: [ended],
            page: 1,
            limit: DEFAULT_HISTORY_PAGE_SIZE,
            totalPages: 1,
            totalItems: 1,
        } satisfies FastingSessionHttpResponsePagedHttpResponse;
        const request = httpMock.expectOne(candidate => candidate.method === 'GET' && candidate.url === `${BASE_URL}/history`);
        expect(request.request.params.get('from')).toBe(from);
        expect(request.request.params.get('to')).toBe(to);
        expect(request.request.params.get('page')).toBe('1');
        expect(request.request.params.get('limit')).toBe(String(DEFAULT_HISTORY_PAGE_SIZE));
        request.flush(history);

        await expect(pending).resolves.toEqual(history);
    });
});

describe('Fasting SDK overview metadata', () => {
    it('preserves alert translation keys and insight parameters from the overview', async () => {
        const pending = firstValueFrom(service.getOverviewStrict());
        const alert = {
            id: 'risky',
            titleKey: 'FASTING.PROMPTS.RISKY_TITLE',
            bodyKey: 'FASTING.PROMPTS.RISKY_BODY',
            tone: 'warning',
        };
        const insight = {
            id: 'symptom-headache',
            titleKey: 'FASTING.INSIGHTS.RECURRING_SYMPTOM_TITLE',
            bodyKey: 'FASTING.INSIGHTS.RECURRING_SYMPTOM_BODY',
            tone: 'neutral',
            bodyParams: { symptom: 'FASTING.CHECK_IN.SYMPTOMS.HEADACHE' },
        };
        const overview = {
            ...createOverview(),
            currentSession: { ...SESSION_RESPONSE, energyLevel: 2 },
            insights: { alerts: [alert], insights: [insight] },
        } satisfies FastingOverviewHttpResponse;
        httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/overview` }).flush(overview);

        await expect(pending).resolves.toEqual({
            ...overview,
            insights: { alerts: [{ ...alert, bodyParams: null }], insights: [insight] },
        });
    });

    it('normalizes a report with no check-in statistics without discarding available fasting totals', async () => {
        const pending = firstValueFrom(service.getOverview());
        const sparseStats = {
            totalCompleted: 1,
            currentStreak: 1,
            averageDurationHours: INTERMITTENT_FAST_HOURS,
            completionRateLast30Days: 100,
            checkInRateLast30Days: 0,
        };
        const overview = { ...createOverview(), stats: sparseStats } satisfies FastingOverviewHttpResponse;
        httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/overview` }).flush(overview);

        await expect(pending).resolves.toEqual({
            ...overview,
            stats: { ...sparseStats, lastCheckInAtUtc: null, topSymptom: null },
        });
    });
});

function createOverview(): {
    currentSession: null;
    history: {
        data: never[];
        limit: number;
        page: number;
        totalItems: number;
        totalPages: number;
    };
    insights: {
        alerts: never[];
        insights: never[];
    };
    stats: {
        averageDurationHours: number;
        endedFastCountLast30Days: number;
        checkInRateLast30Days: number;
        completionRateLast30Days: number;
        currentStreak: number;
        lastCheckInAtUtc: string;
        topSymptom: string;
        totalCompleted: number;
    };
} {
    return {
        currentSession: null,
        stats: {
            totalCompleted: 1,
            currentStreak: 1,
            averageDurationHours: 16,
            endedFastCountLast30Days: 2,
            completionRateLast30Days: 100,
            checkInRateLast30Days: 50,
            lastCheckInAtUtc: '2026-04-12T10:00:00Z',
            topSymptom: 'headache',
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
