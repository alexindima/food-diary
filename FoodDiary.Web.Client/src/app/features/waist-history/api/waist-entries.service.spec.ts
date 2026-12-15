import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, type Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../../environments/environment';
import { registerMeasurementReadTests } from '../../../../testing/measurement-entries-api.contract';
import type { WaistHistoryPageSummaryHttpResponse } from '../../../shared/api/sdk/generated/model/waist-history-page-summary-http-response';
import { calendarDate, utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { WaistEntry } from '../../../shared/models/waist-entry.data';
import { WaistEntriesService } from './waist-entries.service';

const BASE_URL = environment.apiUrls.waists;
const ENTRY_LIMIT = 10;
const MOCK_ENTRY: WaistEntry = {
    revision: 'original-revision',
    id: entityId<'waist-entry'>('wa-1'),
    userId: entityId<'user'>('user-1'),
    date: calendarDate('2026-03-01'),
    circumferenceCm: 82,
};

let service: WaistEntriesService;
let httpMock: HttpTestingController;

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [WaistEntriesService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(WaistEntriesService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('WaistEntriesService reads', () => {
    registerMeasurementReadTests(BASE_URL, MOCK_ENTRY, () => ({ service, httpMock }));
});

describe('WaistEntriesService mutations', () => {
    it('should create entry', async () => {
        const payload = { date: calendarDate('2026-03-28'), circumferenceCm: 80 };

        const pending = firstValueFrom(service.create(payload));

        const req = httpMock.expectOne(BASE_URL);
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toEqual(payload);
        expect(req.request.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/u);
        req.flush(MOCK_ENTRY);
        await expect(pending).resolves.toEqual(MOCK_ENTRY);
    });

    it('should update entry', async () => {
        const payload = { date: calendarDate('2026-03-28'), circumferenceCm: 81 };
        const updated = { ...MOCK_ENTRY, circumferenceCm: 81 };

        const pending = firstValueFrom(service.update(entityId<'waist-entry'>('wa-1'), payload, MOCK_ENTRY.revision));

        const req = httpMock.expectOne(`${BASE_URL}/wa-1?expectedRevision=original-revision`);
        expect(req.request.method).toBe('PUT');
        expect(req.request.body).toEqual(payload);
        req.flush(updated);
        await expect(pending).resolves.toEqual(updated);
    });

    it('should remove entry', () => {
        service.remove(entityId<'waist-entry'>('wa-1'), MOCK_ENTRY.revision).subscribe();

        const req = httpMock.expectOne(`${BASE_URL}/wa-1?expectedRevision=original-revision`);
        expect(req.request.method).toBe('DELETE');
        req.flush(null);
    });
});

describe('Summary and failure contracts', () => {
    const filters = { dateFrom: '2026-01-01', dateTo: '2026-02-01', quantizationDays: 1 };
    it('sends summary parameters and returns buckets', () => {
        const received = vi.fn();
        service.getSummary(filters).subscribe(received);
        const request = httpMock.expectOne(r => r.url === `${BASE_URL}/summary`);
        expect(request.request.method).toBe('GET');
        expect(Object.fromEntries(request.request.params.keys().map(key => [key, request.request.params.get(key)]))).toEqual({
            ...filters,
            quantizationDays: '1',
        });
        const buckets = [{ startDate: calendarDate(filters.dateFrom), endDate: calendarDate(filters.dateTo), averageCircumferenceCm: 75 }];
        request.flush(buckets);
        expect(received).toHaveBeenCalledWith(buckets);
    });
    it('propagates summary errors for recovery instead of inventing empty data', () => {
        const received = vi.fn();
        const error = vi.fn();
        service.getSummary(filters).subscribe({ next: received, error });
        httpMock.expectOne(r => r.url === `${BASE_URL}/summary`).flush({}, { status: 500, statusText: 'Failure' });
        expect(received).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledWith(expect.objectContaining({ status: 500 }));
    });
    it('preserves page data and independent recent-entry limit', () => {
        const received = vi.fn();
        service.getPageSummary({ ...filters, entriesLimit: 500 }).subscribe(received);
        const request = httpMock.expectOne(r => r.url === `${BASE_URL}/page-summary`);
        expect(request.request.params.get('entriesLimit')).toBe('500');
        expect(request.request.params.get('dateFrom')).toBe(filters.dateFrom);
        expect(request.request.params.get('dateTo')).toBe(filters.dateTo);
        expect(request.request.params.get('quantizationDays')).toBe('1');
        const page = {
            entries: [MOCK_ENTRY],
            summary: [],
            heightCm: null,
            goal: { desiredWaistCm: null, startWaistCm: null, startedAtUtc: null },
            goalHistory: [],
        };
        request.flush(page);
        expect(received).toHaveBeenCalledWith({ ...page, latest: null });
    });
    it.each(['create', 'update', 'remove', 'page'] as const)('propagates %s failures', operation => {
        const next = vi.fn();
        const error = vi.fn();
        const payload = { date: calendarDate('2026-04-01'), circumferenceCm: 75 };
        const response: Observable<unknown> =
            operation === 'create'
                ? service.create(payload)
                : operation === 'update'
                  ? service.update(entityId<'waist-entry'>('id'), payload, MOCK_ENTRY.revision)
                  : operation === 'remove'
                    ? service.remove(entityId<'waist-entry'>('id'), MOCK_ENTRY.revision)
                    : service.getPageSummary({ ...filters, entriesLimit: 10 });
        response.subscribe({ next, error });
        const body = { error: 'Metric.AlreadyExists' };
        httpMock.expectOne(() => true).flush(body, { status: 409, statusText: 'Conflict' });
        expect(next).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledWith(expect.objectContaining({ status: 409, error: body }));
    });
});

describe('Waist history page goal records', () => {
    it('preserves dates, instants and results for both active and replaced goals', async () => {
        const dateFrom = calendarDate('2026-03-01');
        const dateTo = calendarDate('2026-03-08');
        const transition = '2026-03-08T07:55:00Z';
        const active = {
            id: 'waist-current-goal',
            targetWaistCm: 78.5,
            startWaistCm: 81,
            startedAtUtc: transition,
            status: 'Active',
        };
        const replaced = {
            id: 'waist-previous-goal',
            targetWaistCm: active.targetWaistCm,
            startWaistCm: 85,
            startedAtUtc: '2026-03-01T07:55:00Z',
            endedAtUtc: transition,
            endWaistCm: 82,
            status: 'Replaced',
        };
        const wire = {
            latest: MOCK_ENTRY,
            entries: [MOCK_ENTRY],
            summary: [{ startDate: dateFrom, endDate: dateTo, averageCircumferenceCm: 81 }],
            heightCm: 175,
            goal: { desiredWaistCm: active.targetWaistCm, startWaistCm: active.startWaistCm, startedAtUtc: transition },
            goalHistory: [active, replaced],
        } satisfies WaistHistoryPageSummaryHttpResponse;

        const pending = firstValueFrom(service.getPageSummary({ dateFrom, dateTo, quantizationDays: 1, entriesLimit: ENTRY_LIMIT }));
        const request = httpMock.expectOne(candidate => candidate.method === 'GET' && candidate.url === `${BASE_URL}/page-summary`);
        expect(request.request.params.get('dateFrom')).toBe(dateFrom);
        expect(request.request.params.get('dateTo')).toBe(dateTo);
        request.flush(wire);

        await expect(pending).resolves.toEqual({
            ...wire,
            goal: { ...wire.goal, startedAtUtc: utcInstant(transition) },
            goalHistory: [
                {
                    ...active,
                    id: entityId<'waist-goal'>(active.id),
                    startedAtUtc: utcInstant(transition),
                    endWaistCm: null,
                    endedAtUtc: null,
                },
                {
                    ...replaced,
                    id: entityId<'waist-goal'>(replaced.id),
                    startedAtUtc: utcInstant(replaced.startedAtUtc),
                    endedAtUtc: utcInstant(transition),
                },
            ],
        });
    });
});
