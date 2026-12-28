import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../../environments/environment';
import { SKIP_GLOBAL_LOADING } from '../../../constants/global-loading-context.tokens';
import type { HydrationDailyHttpResponse } from '../../../shared/api/sdk/generated/model/hydration-daily-http-response';
import type { HydrationDaily, HydrationEntry } from '../../../shared/models/hydration.data';
import { calendarDate, utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { HydrationService } from './hydration.service';

const ENTRY_AMOUNT_ML = 250;
const TEST_YEAR = 2026;
const TEST_DAY = 28;
const BASE_URL = environment.apiUrls.hydration;
const TEST_DATE = new Date('2026-03-28T12:00:00.000Z');
const MOCK_DAILY: HydrationDaily = {
    dateUtc: calendarDate('2026-03-28T00:00:00.000Z'),
    totalMl: 1500,
    goalMl: 2500,
};
const MOCK_ENTRY: HydrationEntry = {
    id: entityId<'hydration-entry'>('h-1'),
    timestampUtc: utcInstant('2026-03-28T12:00:00.000Z'),
    amountMl: ENTRY_AMOUNT_ML,
};

let service: HydrationService;
let httpMock: HttpTestingController;
beforeEach(() => {
    TestBed.configureTestingModule({ providers: [HydrationService, provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(HydrationService);
    httpMock = TestBed.inject(HttpTestingController);
});
afterEach(() => {
    httpMock.verify();
});

describe('HydrationService', () => {
    it('deletes the exact owner entry and propagates a failure for retry', () => {
        let failed = false;
        service.deleteEntry(MOCK_ENTRY.id).subscribe({
            error: () => {
                failed = true;
            },
        });
        const request = httpMock.expectOne(`${BASE_URL}/${MOCK_ENTRY.id}`);
        expect(request.request.method).toBe('DELETE');
        request.flush(null, { status: HttpStatusCode.InternalServerError, statusText: 'Failure' });
        expect(failed).toBe(true);
    });

    it('retries lost completion with the original key, instant and amount', async () => {
        vi.useFakeTimers();
        try {
            const result = firstValueFrom(service.addEntry(ENTRY_AMOUNT_ML, TEST_DATE, 'same-action'));
            const first = httpMock.expectOne(BASE_URL);
            first.flush({ error: 'Idempotency.LeaseLost' }, { status: HttpStatusCode.Conflict, statusText: 'Lost' });
            await vi.runOnlyPendingTimersAsync();
            const second = httpMock.expectOne(BASE_URL);
            expect(second.request.headers.get('Idempotency-Key')).toBe('same-action');
            expect(second.request.body).toStrictEqual(first.request.body);
            second.flush(MOCK_ENTRY);
            expect(await result).toStrictEqual(MOCK_ENTRY);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('HydrationService UTC history', () => {
    it('requests the exact UTC day silently and preserves same-time portions as distinct entries', async () => {
        const day = calendarDate('2026-03-28');
        const entries = [MOCK_ENTRY, { ...MOCK_ENTRY, id: entityId<'hydration-entry'>('h-2'), amountMl: 175 }];
        const pending = firstValueFrom(service.getEntriesUtc(day));
        const req = httpMock.expectOne({ method: 'GET', url: `${BASE_URL}?dateUtc=${day}` });
        expect(req.request.context.get(SKIP_GLOBAL_LOADING)).toBe(true);
        req.flush(entries);
        await expect(pending).resolves.toEqual(entries);
    });

    it('propagates a failed history request so the caller can retry', async () => {
        const pending = firstValueFrom(service.getEntriesUtc(calendarDate('2026-03-28')));
        const req = httpMock.expectOne(r => r.url === BASE_URL);
        req.flush(null, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Unavailable' });
        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.ServiceUnavailable });
    });
});

describe('HydrationService reading and additions', () => {
    it('should get daily hydration', async () => {
        const pending = firstValueFrom(service.getDaily(TEST_DATE));

        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/daily`);
        expect(req.request.params.get('dateUtc')).toBe('2026-03-28');
        req.flush(MOCK_DAILY);
        await expect(pending).resolves.toEqual(MOCK_DAILY);
    });

    it.each([
        { shape: 'null', goal: { goalMl: null } },
        { shape: 'omitted', goal: {} },
    ])('preserves recorded water after a successful read without a goal ($shape)', async ({ goal }) => {
        const daily = firstValueFrom(service.getDaily(TEST_DATE));
        const req = httpMock.expectOne(candidate => candidate.url === `${BASE_URL}/daily` && candidate.method === 'GET');
        expect(req.request.params.get('dateUtc')).toBe('2026-03-28');
        const response: HydrationDailyHttpResponse = { dateUtc: MOCK_DAILY.dateUtc, totalMl: MOCK_DAILY.totalMl, ...goal };
        req.flush(response);

        expect(await daily).toStrictEqual({ ...MOCK_DAILY, goalMl: null });
    });

    it('should return default daily on error', async () => {
        const pending = firstValueFrom(service.getDaily(TEST_DATE));

        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/daily`);
        req.flush('Server error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        const daily = await pending;
        expect(daily.totalMl).toBe(0);
        expect(daily.goalMl).toBeNull();
        expect(daily.dateUtc).toBe('2026-03-28');
    });

    it('should get entries for date', async () => {
        const pending = firstValueFrom(service.getEntries(TEST_DATE));

        const req = httpMock.expectOne(r => r.url === BASE_URL);
        expect(req.request.method).toBe('GET');
        expect(req.request.params.get('dateUtc')).toBe('2026-03-28');
        req.flush([MOCK_ENTRY]);
        await expect(pending).resolves.toEqual([MOCK_ENTRY]);
    });

    it('should return empty array on entries error', async () => {
        const pending = firstValueFrom(service.getEntries(TEST_DATE));

        const req = httpMock.expectOne(r => r.url === BASE_URL);
        req.flush('Server error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        await expect(pending).resolves.toEqual([]);
    });

    it('should preserve the local calendar date instead of converting it to UTC', () => {
        const localDate = new Date(TEST_YEAR, 2, TEST_DAY, 0, 0, 0);

        service.getEntries(localDate).subscribe();

        const req = httpMock.expectOne(r => r.url === BASE_URL);
        expect(req.request.params.get('dateUtc')).toBe('2026-03-28');
        req.flush([]);
    });

    it('should add entry', async () => {
        const timestamp = new Date('2026-03-28T14:30:00.000Z');

        const pending = firstValueFrom(service.addEntry(ENTRY_AMOUNT_ML, timestamp));

        const req = httpMock.expectOne(BASE_URL);
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toEqual({
            amountMl: ENTRY_AMOUNT_ML,
            timestampUtc: timestamp.toISOString(),
        });
        expect(req.request.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/u);
        req.flush(MOCK_ENTRY);
        await expect(pending).resolves.toEqual(MOCK_ENTRY);
    });

    it('should rethrow add entry errors', () => {
        const timestamp = new Date('2026-03-28T14:30:00.000Z');
        let errorStatus: number | null = null;

        service.addEntry(ENTRY_AMOUNT_ML, timestamp).subscribe({
            error: (error: unknown) => {
                errorStatus = error instanceof Error ? null : getStatus(error);
            },
        });

        const req = httpMock.expectOne(BASE_URL);
        req.flush('Server error', { status: HttpStatusCode.BadRequest, statusText: 'Bad Request' });

        expect(errorStatus).toBe(HttpStatusCode.BadRequest);
    });
});

function getStatus(error: unknown): number | null {
    if (typeof error !== 'object' || error === null || !('status' in error)) {
        return null;
    }

    const status = error.status;
    return typeof status === 'number' ? status : null;
}
