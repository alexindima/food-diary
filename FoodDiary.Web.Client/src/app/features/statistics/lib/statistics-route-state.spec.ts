import { type HttpInterceptorFn, HttpResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationStart, provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../../services/auth.service';
import { FeatureAccessService } from '../../../shared/api/feature-access.service';
import { NORMALIZE_ROUTE_QUERY } from '../../../shared/navigation/query-normalization';
import type { NutritionChartTab, StatisticsRange } from './statistics-data-mapper';
import { firstStatisticsQueryValue } from './statistics-route-query';
import { connectStatisticsRouteState } from './statistics-route-state';

@Component({ template: '', changeDetection: ChangeDetectionStrategy.OnPush })
class StatisticsRoute {
    public readonly range = input(null, { transform: firstStatisticsQueryValue });
    public readonly nutritionTab = input(null, { transform: firstStatisticsQueryValue });
    public readonly dateFrom = input(null, { transform: firstStatisticsQueryValue });
    public readonly dateTo = input(null, { transform: firstStatisticsQueryValue });
    public readonly selectedRange = signal<StatisticsRange>('week');
    public readonly selectedNutritionTab = signal<NutritionChartTab>('calories');
    public readonly customRangeModel = signal<{ range: { start: Date; end: Date } | null }>({ range: null });
    public readonly periodOffset = signal(0);
    public readonly preferredRange = () => 'month' as const;
    public readonly initialize = vi.fn();
    public constructor() {
        connectStatisticsRouteState(this, () => ({
            range: this.range(),
            nutritionTab: this.nutritionTab(),
            dateFrom: this.dateFrom(),
            dateTo: this.dateTo(),
        }));
    }
}

it('shares the access check with initial URL normalization and refreshes on actual navigation', async () => {
    const requests = vi.fn<HttpInterceptorFn>(() => of(new HttpResponse({ body: { enabledFeatures: ['sample'] } })));
    TestBed.configureTestingModule({
        providers: [
            provideRouter(
                [
                    { path: 'statistics', component: StatisticsRoute },
                    { path: 'other', component: StatisticsRoute },
                ],
                withComponentInputBinding(),
            ),
            provideHttpClient(withInterceptors([requests])),
            { provide: AuthService, useValue: { getUserId: signal('user'), getSessionKey: signal('session') } },
        ],
    });
    const access = TestBed.inject(FeatureAccessService);
    const harness = await RouterTestingHarness.create();
    await harness.fixture.whenStable();
    requests.mockClear();
    const router = TestBed.inject(Router);
    await harness.navigateByUrl('/statistics?campaign=qa', StatisticsRoute);
    await harness.fixture.whenStable();
    expect(router.parseUrl(router.url).queryParams).toEqual({ campaign: 'qa', range: 'month' });
    expect(access.enabled('sample')()).toBe(true);
    expect(requests).toHaveBeenCalledOnce();

    requests.mockClear();
    await router.navigateByUrl('/statistics?range=week', { replaceUrl: true });
    await harness.fixture.whenStable();
    expect(requests).toHaveBeenCalledOnce();

    requests.mockClear();
    await router.navigateByUrl('/other?range=week', { replaceUrl: true, info: NORMALIZE_ROUTE_QUERY });
    await harness.fixture.whenStable();
    expect(requests).toHaveBeenCalledOnce();
});

describe('Statistics route state ownership', () => {
    it('preserves scrolling when report metrics change through the URL', async () => {
        TestBed.configureTestingModule({
            providers: [provideRouter([{ path: 'statistics', component: StatisticsRoute }], withComponentInputBinding())],
        });
        const harness = await RouterTestingHarness.create();
        const page = await harness.navigateByUrl('/statistics?campaign=qa', StatisticsRoute);
        const router = TestBed.inject(Router);
        const scrollBehaviors: Array<'manual' | 'after-transition' | undefined> = [];
        router.events.subscribe(event => {
            if (event instanceof NavigationStart) {
                scrollBehaviors.push(router.currentNavigation()?.extras.scroll);
            }
        });

        for (const tab of ['calories', 'water', 'macros'] as const) {
            scrollBehaviors.length = 0;
            page.selectedNutritionTab.set(tab);
            TestBed.tick();
            await harness.fixture.whenStable();
            expect(scrollBehaviors).toHaveLength(1);
            expect(scrollBehaviors[0], 'Report metric changes must preserve the current scroll position').toBe('manual');
            expect(router.parseUrl(router.url).queryParams).toEqual({
                campaign: 'qa',
                range: 'month',
                ...(tab === 'macros' ? {} : { nutritionTab: tab }),
            });
        }
    });

    it('restores a report from its URL, writes changed selections, and restores query navigation', async () => {
        TestBed.configureTestingModule({
            providers: [provideRouter([{ path: 'statistics', component: StatisticsRoute }], withComponentInputBinding())],
        });
        const harness = await RouterTestingHarness.create();
        const original = '/statistics?range=custom&range=year&dateFrom=2025-01-01&dateTo=2025-01-25&nutritionTab=macros&campaign=qa';
        const page = await harness.navigateByUrl(original, StatisticsRoute);
        expect(page.selectedRange()).toBe('custom');
        expect(page.selectedNutritionTab()).toBe('macros');
        expect(page.customRangeModel().range?.start).toEqual(new Date('2025-01-01T00:00:00'));
        page.selectedRange.set('year');
        page.selectedNutritionTab.set('fiber');
        TestBed.tick();
        await harness.fixture.whenStable();
        const router = TestBed.inject(Router);
        expect(router.parseUrl(router.url).queryParams).toEqual({ range: 'year', nutritionTab: 'fiber', campaign: 'qa' });
        await harness.navigateByUrl(original, StatisticsRoute);
        expect(page.selectedRange()).toBe('custom');
        expect(page.selectedNutritionTab()).toBe('macros');
        expect(page.customRangeModel().range?.end).toEqual(new Date('2025-01-25T00:00:00'));
        await harness.navigateByUrl('/statistics?campaign=qa', StatisticsRoute);
        expect(page.selectedRange()).toBe('month');
        expect(page.selectedNutritionTab()).toBe('macros');
        expect(page.customRangeModel().range?.end).toEqual(new Date('2025-01-25T00:00:00'));
        expect(page.initialize).toHaveBeenCalledOnce();
    });

    it('normalizes malformed report filters while preserving unrelated URL keys', async () => {
        TestBed.configureTestingModule({
            providers: [provideRouter([{ path: 'statistics', component: StatisticsRoute }], withComponentInputBinding())],
        });
        const harness = await RouterTestingHarness.create();
        const page = await harness.navigateByUrl(
            '/statistics?range=custom&dateFrom=2025-02-29&dateTo=2025-03-01&nutritionTab=wrong&campaign=qa',
            StatisticsRoute,
        );
        await harness.fixture.whenStable();
        expect(page.selectedRange()).toBe('month');
        expect(TestBed.inject(Router).parseUrl(TestBed.inject(Router).url).queryParams).toEqual({ range: 'month', campaign: 'qa' });
    });
});
