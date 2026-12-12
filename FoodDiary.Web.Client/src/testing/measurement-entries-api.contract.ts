import { HttpStatusCode } from '@angular/common/http';
import type { HttpTestingController } from '@angular/common/http/testing';
import { firstValueFrom, type Observable } from 'rxjs';
import { beforeEach, expect, it } from 'vitest';

import { SKIP_GLOBAL_LOADING } from '../app/constants/global-loading-context.tokens';
import { type CalendarDate, optionalCalendarDate } from '../app/shared/models/semantics/date-value';

type MeasurementReads<Entry> = {
    getEntries: (filters?: { dateFrom: string; dateTo?: string; limit?: number; sort?: 'desc' }) => Observable<Entry[]>;
    getLatest: () => Observable<Entry | null>;
    getHistoryPage: (dateTo?: CalendarDate) => Observable<Entry[]>;
};

export function registerMeasurementReadTests<Entry extends object>(
    baseUrl: string,
    entry: Entry,
    getContext: () => { service: MeasurementReads<Entry>; httpMock: HttpTestingController },
): void {
    let service: MeasurementReads<Entry>;
    let httpMock: HttpTestingController;
    beforeEach(() => {
        ({ service, httpMock } = getContext());
    });

    it('loads entries without adding query parameters by default', async () => {
        const pending = firstValueFrom(service.getEntries());
        httpMock.expectOne({ method: 'GET', url: baseUrl }).flush([entry]);
        await expect(pending).resolves.toEqual([entry]);
    });

    it('sends the date range, page size and sort order', async () => {
        const pending = firstValueFrom(service.getEntries({ dateFrom: '2026-01-01', dateTo: '2026-03-01', limit: 10, sort: 'desc' }));
        const req = httpMock.expectOne(r => r.url === baseUrl && r.method === 'GET');
        expect(req.request.params.get('dateFrom')).toBe('2026-01-01');
        expect(req.request.params.get('dateTo')).toBe('2026-03-01');
        expect(req.request.params.get('limit')).toBe('10');
        expect(req.request.params.get('sort')).toBe('desc');
        req.flush([entry]);
        await expect(pending).resolves.toEqual([entry]);
    });

    it.each([undefined, ''])('omits empty filters with dateTo=%j', async dateTo => {
        const pending = firstValueFrom(service.getEntries({ dateFrom: '', dateTo, limit: undefined }));
        const req = httpMock.expectOne({ method: 'GET', url: baseUrl });
        expect(req.request.params.keys()).toEqual([]);
        req.flush([entry]);
        await expect(pending).resolves.toEqual([entry]);
    });

    it('returns an empty list when loading entries fails', async () => {
        const pending = firstValueFrom(service.getEntries());
        httpMock.expectOne({ method: 'GET', url: baseUrl }).flush('Server error', {
            status: HttpStatusCode.InternalServerError,
            statusText: 'Internal Server Error',
        });
        await expect(pending).resolves.toEqual([]);
    });

    it('returns the latest measurement', async () => {
        const pending = firstValueFrom(service.getLatest());
        httpMock.expectOne({ method: 'GET', url: `${baseUrl}/latest` }).flush(entry);
        await expect(pending).resolves.toEqual(entry);
    });

    it('returns null if there is no latest measurement', async () => {
        const pending = firstValueFrom(service.getLatest());
        httpMock.expectOne({ method: 'GET', url: `${baseUrl}/latest` }).flush('Not found', {
            status: HttpStatusCode.NotFound,
            statusText: 'Not Found',
        });
        await expect(pending).resolves.toBeNull();
    });

    it.each([undefined, '2026-03-01'])('requests only 21 newest rows up to %s, without global loading', async dateTo => {
        const pending = firstValueFrom(service.getHistoryPage(optionalCalendarDate(dateTo)));
        const request = httpMock.expectOne(r => r.url === baseUrl && r.method === 'GET');
        expect(request.request.params.get('limit')).toBe('21');
        expect(request.request.params.get('sort')).toBe('desc');
        expect(request.request.params.get('dateTo')).toBe(dateTo ?? null);
        expect(request.request.params.has('dateFrom')).toBe(false);
        expect(request.request.context.get(SKIP_GLOBAL_LOADING)).toBe(true);
        request.flush([entry]);
        await expect(pending).resolves.toEqual([entry]);
    });

    it('propagates history errors so the dialog can retry instead of showing empty history', async () => {
        const pending = firstValueFrom(service.getHistoryPage());
        httpMock.expectOne(r => r.url === baseUrl && r.method === 'GET').flush({}, { status: 503, statusText: 'Unavailable' });
        await expect(pending).rejects.toMatchObject({ status: 503 });
    });
}
