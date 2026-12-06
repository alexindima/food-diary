import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { withAdminReportingPeriod } from './admin-reporting-period.guard';

@Component({ template: '', changeDetection: ChangeDetectionStrategy.OnPush })
class TestPageComponent {}

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [
            provideRouter([
                withAdminReportingPeriod({ path: '', component: TestPageComponent, canActivate: [(): true => true] }, 'month'),
                withAdminReportingPeriod({ path: 'accounts', component: TestPageComponent }),
                withAdminReportingPeriod({ path: 'retention', component: TestPageComponent }, '30d', 'activity_'),
                { path: 'mail', component: TestPageComponent },
            ]),
        ],
    });
});

describe('Admin reporting period routing', () => {
    it('starts with the first report default and shares the latest selection in both directions', async () => {
        await RouterTestingHarness.create('/');
        const router = TestBed.inject(Router);

        await router.navigateByUrl('/accounts?search=recent&page=2#results');
        expect(router.url).toBe('/accounts?search=recent&page=2&period=month#results');

        await router.navigateByUrl('/accounts?search=recent&period=7d');
        await router.navigateByUrl('/');
        expect(router.url).toBe('/?period=7d');

        await router.navigateByUrl('/accounts');
        expect(router.url).toBe('/accounts?period=7d');
    });

    it('retains a custom UTC selection across reports and gives the retention cohort its own query parameters', async () => {
        const range = 'from=2024-02-28&to=2024-02-29';
        await RouterTestingHarness.create(`/?period=custom&${range}`);
        const router = TestBed.inject(Router);

        await router.navigateByUrl('/retention?period=90d&activity_from=2023-01-01');
        expect(router.url).toBe('/retention?period=90d&activity_period=custom&activity_from=2024-02-28&activity_to=2024-02-29');

        await router.navigateByUrl('/retention?period=90d&activity_period=all');
        await router.navigateByUrl('/');
        expect(router.url).toBe('/?period=all');
    });

    it('keeps mail, incomplete ranges and unknown presets out of the shared selection', async () => {
        await RouterTestingHarness.create('/mail?period=today');
        const router = TestBed.inject(Router);

        await router.navigateByUrl('/');
        expect(router.url).toBe('/');
        await router.navigateByUrl('/?period=7d');
        await router.navigateByUrl('/accounts?period=custom&from=2024-02-31');
        expect(router.url).toBe('/accounts?period=custom&from=2024-02-31');
        await router.navigateByUrl('/accounts?period=unknown');
        expect(router.url).toBe('/accounts?period=unknown');

        await router.navigateByUrl('/mail');
        expect(router.url).toBe('/mail');
        await router.navigateByUrl('/mail?period=90d');
        await router.navigateByUrl('/accounts');
        expect(router.url).toBe('/accounts?period=7d');
    });
});
