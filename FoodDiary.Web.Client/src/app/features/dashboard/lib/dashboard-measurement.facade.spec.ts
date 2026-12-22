import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../../environments/environment';
import { requiredItem } from '../../../../testing/required-item';
import { DASHBOARD_MEASUREMENT_PROVIDERS } from '../../../composition/dashboard-measurement.providers';
import { SKIP_GLOBAL_LOADING } from '../../../constants/global-loading-context.tokens';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { type DashboardMeasurement, DashboardMeasurementFacade } from './dashboard-measurement.facade';

const DATE = '2026-12-22';
const MIDNIGHT = '2026-12-22T00:00:00.000Z';
const REVISION = 'original-revision';
const VALUE = 82.35;
const UPDATED = 82.45;
const ORIGINAL: DashboardMeasurement = {
    id: entityId<'weight-entry'>('entry'),
    kind: 'weight',
    date: calendarDate(DATE),
    revision: REVISION,
    value: VALUE,
};
const METRICS = [
    { kind: 'weight', url: environment.apiUrls.weights, field: 'weightKg' },
    { kind: 'length', url: environment.apiUrls.waists, field: 'circumferenceCm' },
] as const;

it('can be provided by a dashboard card before any history or HTTP dependency is available', () => {
    TestBed.configureTestingModule({ providers: [DashboardMeasurementFacade] });
    expect(TestBed.inject(DashboardMeasurementFacade)).toBeDefined();
});

describe.each(METRICS)('Dashboard measurements for $kind', ({ kind, url, field }) => {
    const response = { id: 'entry', userId: 'user', date: DATE, revision: REVISION, [field]: VALUE };
    const measurement = { ...ORIGINAL, kind };
    let api: DashboardMeasurementFacade;
    let http: HttpTestingController;
    let invalidation: NutritionDataInvalidationService;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [...DASHBOARD_MEASUREMENT_PROVIDERS, DashboardMeasurementFacade, provideHttpClient(), provideHttpClientTesting()],
        });
        api = TestBed.inject(DashboardMeasurementFacade);
        http = TestBed.inject(HttpTestingController);
        invalidation = TestBed.inject(NutritionDataInvalidationService);
    });

    afterEach(() => {
        http.verify();
    });

    it('loads the newest entries through the selected calendar day and forwards the original edit revision', async () => {
        const read = api.historyAsync(kind, '2026-12-22T00:00:00+14:00');
        const history = await requestAsync(http, 'GET', url);
        expect(history.request.context.get(SKIP_GLOBAL_LOADING)).toBe(true);
        expect(history.request.params.get('dateTo')).toBe(MIDNIGHT);
        expect(history.request.params.get('limit')).toBe('30');
        expect(history.request.params.get('sort')).toBe('desc');
        history.flush([response]);
        const entries = await read;
        expect(entries).toEqual([measurement]);

        const save = api.saveAsync(kind, MIDNIGHT, UPDATED, requiredItem(entries, 0));
        const edit = await requestAsync(http, 'PUT', `${url}/entry`);
        expect(edit.request.params.get('expectedRevision')).toBe(REVISION);
        expect(edit.request.body).toEqual({ date: MIDNIGHT, [field]: UPDATED });
        expect(invalidation.dashboardVersion()).toBe(0);
        edit.flush({ ...response, [field]: UPDATED, revision: 'next' });
        await expect(save).resolves.toEqual({ ...measurement, value: UPDATED, revision: 'next' });
        expect(invalidation.dashboardVersion()).toBe(1);
        expect(invalidation.statisticsVersion()).toBe(1);
    });

    it('creates the new measurement on the selected day without losing precision', async () => {
        const save = api.saveAsync(kind, DATE, VALUE, null);
        const request = await requestAsync(http, 'POST', url);
        expect(request.request.body).toEqual({ date: MIDNIGHT, [field]: VALUE });
        request.flush(response);
        await expect(save).resolves.toEqual(measurement);
        expect(invalidation.dashboardVersion()).toBe(1);
        expect(invalidation.statisticsVersion()).toBe(1);
    });

    it('keeps read and write failures observable and leaves the dashboard unchanged', async () => {
        const read = api.historyAsync(kind, DATE);
        const history = await requestAsync(http, 'GET', url);
        history.flush({}, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Unavailable' });
        await expect(read).rejects.toMatchObject({ status: HttpStatusCode.ServiceUnavailable });
        const save = api.saveAsync(kind, DATE, VALUE, null);
        const request = await requestAsync(http, 'POST', url);
        request.flush({}, { status: HttpStatusCode.Conflict, statusText: 'Conflict' });
        await expect(save).rejects.toMatchObject({ status: HttpStatusCode.Conflict });
        expect(invalidation.dashboardVersion()).toBe(0);
        expect(invalidation.statisticsVersion()).toBe(0);
    });
});

it('rejects an invalid day, value, missing revision and mismatched original before accessing a feature', async () => {
    TestBed.configureTestingModule({ providers: [DashboardMeasurementFacade] });
    const api = TestBed.inject(DashboardMeasurementFacade);
    await expect(api.historyAsync('weight', '2026-02-30')).rejects.toThrow(RangeError);
    await expect(api.saveAsync('length', DATE, Number.NaN, null)).rejects.toThrow(RangeError);
    await expect(api.saveAsync('weight', DATE, VALUE, { ...ORIGINAL, revision: ' ' })).rejects.toThrow('Invalid measurement edit');
    await expect(api.saveAsync('weight', '2026-12-23', VALUE, ORIGINAL)).rejects.toThrow('Invalid measurement edit');
    await expect(api.saveAsync('length', DATE, VALUE, ORIGINAL)).rejects.toThrow('Measurement kind changed');
});

async function requestAsync(http: HttpTestingController, method: string, url: string): Promise<TestRequest> {
    return vi.waitFor(() => http.expectOne(request => request.method === method && request.url === url));
}
