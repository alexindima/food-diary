import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { assert, expect, it, vi } from 'vitest';

import { environment } from '../../../environments/environment';
import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { UserService } from '../../shared/api/user.service';
import { MeasurementSystemService } from '../../shared/measurements/measurement-system.service';
import { StatisticsFacade } from './lib/statistics.facade';
import statisticsRoutes from './statistics.routes';

const CALORIE_GOAL = 2050;
const WATER_ML = 150;
const WEIGHT_KG = 74.2;
const FROM_DAY = '2025-10-25';
const TO_DAY = '2025-10-26';
const REPORT_ROUTE = `/statistics?range=custom&dateFrom=${FROM_DAY}&dateTo=${TO_DAY}`;
const REPORT_API = `${environment.apiUrls.statistics}/summary`;
const EMPTY = { nutrition: [], weight: [], waist: [], days: [] };
const meal = {
    dateFrom: '2025-10-25T00:00:00.000Z',
    dateTo: '2025-10-25T23:59:59.999Z',
    totalCalories: 0,
    averageProteins: 0,
    averageFats: 0,
    averageCarbs: 0,
    averageFiber: 0,
    totalProteins: 0,
    totalFats: 0,
    totalCarbs: 0,
    totalFiber: 0,
    mealCount: 1,
    trackedDayCount: 1,
};
const summary = {
    ...EMPTY,
    nutrition: [meal, { ...meal, mealCount: 0, trackedDayCount: 0, dateFrom: '2025-10-26T00:00:00.000Z' }],
    weight: [{ startDate: FROM_DAY, endDate: FROM_DAY, averageWeightKg: WEIGHT_KG }],
};

function configureReportHttp(): HttpTestingController {
    TestBed.configureTestingModule({
        providers: [
            provideRouter(
                [
                    { path: 'statistics', children: statisticsRoutes },
                    { path: 'elsewhere', children: [] },
                ],
                withComponentInputBinding(),
            ),
            provideTranslateTesting({ lang: 'en', fallbackLang: 'en' }),
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: UserService, useValue: { user: signal(null) } },
        ],
    });
    return TestBed.inject(HttpTestingController);
}

function request(http: HttpTestingController): TestRequest {
    const req = http.expectOne(item => item.url === REPORT_API);
    expect(req.request.params.get('quantizationDays')).toBe('1');
    return req;
}
it('loads measurements and calendar goals with the current report even when comparison fails', async () => {
    const http = configureReportHttp();
    TestBed.inject(MeasurementSystemService).setSystem('metric');
    const harness = await RouterTestingHarness.create(REPORT_ROUTE);
    const current = request(http);
    expect(current.request.params.get('bodyDateFrom')).toBe(FROM_DAY);
    expect(current.request.params.get('bodyDateTo')).toBe(TO_DAY);
    current.flush({
        ...summary,
        days: [{ date: FROM_DAY, calorieGoal: CALORIE_GOAL, waterMl: WATER_ML, waterByTimeMl: [WATER_ML, 0, 0, 0, 0], meals: [] }],
    });
    harness.detectChanges();
    const prev = request(http);
    expect(prev.request.params.get('bodyDateFrom')).toBe('2025-10-23');
    expect(current.request.params.get('includeBodyMetrics')).not.toBe('false');
    expect(prev.request.params.get('includeBodyMetrics')).toBe('false');
    const overview = harness.routeNativeElement?.querySelector('fd-statistics-overview-card');
    assert.exists(overview);
    expect(overview.textContent).toContain('STATISTICS.PANELS.COMPARISON_LOADING');
    prev.flush(null, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Offline' });
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(overview.textContent).toContain('STATISTICS.PANELS.COMPARISON_UNAVAILABLE');
    });
    expect(harness.routeNativeElement?.querySelector('[data-measure="weight"]')?.textContent).toContain('74.2');
    const facade = harness.routeDebugElement?.injector.get(StatisticsFacade);
    assert.isDefined(facade);
    expect(facade.report().buckets.map(bucket => bucket.values.calories)).toEqual([0, null]);
    expect(facade.report().buckets[0]?.goals.calories).toBe(CALORIE_GOAL);
    expect(facade.measures().water).toEqual([WATER_ML, null]);
    expect(facade.report().comparisonAvailable).toBe(false);
    const toasts = TestBed.inject(FdUiToastService);
    const [toast] = toasts.toasts();
    assert.isDefined(toast);
    expect(toast).toMatchObject({ message: 'STATISTICS.COMPARISON_FAILED', action: 'ERRORS.RETRY', duration: 0 });
    toasts.triggerAction(toast.id);
    harness.detectChanges();
    const retried = request(http);
    expect(retried.request.urlWithParams).toBe(prev.request.urlWithParams);
    expect(overview.textContent).toContain('STATISTICS.PANELS.COMPARISON_LOADING');
    retried.flush(EMPTY);
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(overview.textContent).toContain('STATISTICS.PANELS.NO_COMPARISON');
    });
    expect(facade.report().comparisonAvailable).toBe(true);
    expect(toasts.toasts().filter(item => !item.leaving)).toHaveLength(0);
    http.verify();
});
it('dismisses a failed comparison on period change and prevents a stale retry', async () => {
    const http = configureReportHttp();
    const harness = await RouterTestingHarness.create(REPORT_ROUTE);
    request(http).flush(summary);
    harness.detectChanges();
    request(http).flush(null, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Offline' });
    const toasts = TestBed.inject(FdUiToastService);
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(toasts.toasts()).toHaveLength(1);
    });
    const [toast] = toasts.toasts();
    assert.isDefined(toast);
    await harness.navigateByUrl('/statistics?range=week');
    expect(toasts.toasts().filter(item => !item.leaving)).toHaveLength(0);
    toasts.triggerAction(toast.id);
    request(http).flush(EMPTY);
    harness.detectChanges();
    request(http).flush(EMPTY);
    harness.detectChanges();
    expect(toasts.toasts().filter(item => !item.leaving)).toHaveLength(0);
    http.verify();
});
it('keeps measurements during a same-period refresh and removes them on an empty response', async () => {
    const http = configureReportHttp();
    const harness = await RouterTestingHarness.create(REPORT_ROUTE);
    request(http).flush({ ...summary, nutrition: [] });
    harness.detectChanges();
    request(http).flush(EMPTY);
    harness.detectChanges();
    const facade = harness.routeDebugElement?.injector.get(StatisticsFacade);
    assert.isDefined(facade);
    expect(facade.measures().weight).toEqual([WEIGHT_KG, null]);
    facade.reload();
    harness.detectChanges();
    expect(facade.isLoading()).toBe(true);
    expect(facade.measures().weight).toEqual([WEIGHT_KG, null]);
    const refreshed = request(http);
    expect(refreshed.request.params.get('bodyDateFrom')).toBe(FROM_DAY);
    expect(refreshed.request.params.get('bodyDateTo')).toBe(TO_DAY);
    refreshed.flush(EMPTY);
    harness.detectChanges();
    request(http).flush(EMPTY);
    harness.detectChanges();
    expect(facade.measures().weight).toEqual([null, null]);
    http.verify();
});
it('hides measurements from the previous dates while loading a different period', async () => {
    const http = configureReportHttp();
    const harness = await RouterTestingHarness.create(REPORT_ROUTE);
    request(http).flush(summary);
    harness.detectChanges();
    request(http).flush(EMPTY);
    harness.detectChanges();
    const facade = harness.routeDebugElement?.injector.get(StatisticsFacade);
    assert.isDefined(facade);
    expect(facade.measures().weight).toEqual([WEIGHT_KG, null]);
    await harness.navigateByUrl('/statistics?range=week');
    expect(facade.isLoading()).toBe(true);
    expect(facade.hasStatisticsResponse()).toBe(false);
    expect(facade.measures().weight).not.toContain(WEIGHT_KG);
    request(http).flush(EMPTY);
    harness.detectChanges();
    request(http).flush(EMPTY);
    harness.detectChanges();
    expect(facade.hasStatisticsResponse()).toBe(true);
    expect(facade.measures().weight.length).toBeGreaterThan(0);
    expect(facade.measures().weight.every(value => value === null)).toBe(true);
    http.verify();
});
it('cancels stale reports and comparisons and starts a fresh request on return', async () => {
    const http = configureReportHttp();
    const harness = await RouterTestingHarness.create(REPORT_ROUTE);
    const first = request(http);
    await harness.navigateByUrl('/statistics?range=week');
    expect(first.cancelled).toBe(true);
    request(http).flush(EMPTY);
    harness.detectChanges();
    const previous = request(http);
    await harness.navigateByUrl('/statistics?range=year');
    expect(previous.cancelled).toBe(true);
    const year = request(http);
    await harness.navigateByUrl('/elsewhere');
    expect(year.cancelled).toBe(true);
    await harness.navigateByUrl(REPORT_ROUTE);
    const returned = request(http);
    expect(returned.request.params.get('bodyDateFrom')).toBe(FROM_DAY);
    expect(returned.request.params.get('bodyDateTo')).toBe(TO_DAY);
    harness.fixture.destroy();
    expect(returned.cancelled).toBe(true);
    http.verify();
});
