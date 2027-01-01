import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FdTourService } from 'fd-tour';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { ExportService } from '../../../shared/api/export.service';
import { UserService } from '../../../shared/api/user.service';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';
import { StatisticsService } from '../api/statistics.service';
import { StatisticsFacade } from '../lib/statistics.facade';
import type { StatisticsSummary } from '../models/statistics.data';
import { StatisticsComponent } from './statistics';

const blank: StatisticsSummary = { nutrition: [], weight: [], waist: [], days: [] };
const initial = '/statistics?range=custom&dateFrom=2025-01-03&dateTo=2025-01-09';
function setup(): { getSummary: Mock<StatisticsService['getSummary']>; exportDiary: Mock } {
    const getSummary = vi.fn<StatisticsService['getSummary']>().mockReturnValue(of(blank));
    const exportDiary = vi.fn().mockReturnValue(of(undefined));
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting({ lang: 'en', fallbackLang: 'en' }),
            provideRouter([{ path: 'statistics', component: StatisticsComponent }], withComponentInputBinding()),
            { provide: StatisticsService, useValue: { getSummary } },
            { provide: ExportService, useValue: { exportDiary } },
            { provide: UserService, useValue: { user: signal(null) } },
        ],
    });
    return { getSummary, exportDiary };
}
function element(host: Element | null, selector: string): HTMLElement {
    const result = host?.querySelector<HTMLElement>(selector);
    if (result === null || result === undefined) {
        throw new Error(`Missing ${selector}`);
    }
    return result;
}
function enterEndDate(harness: RouterTestingHarness, value: string): void {
    const input = element(harness.routeNativeElement, '.dates fd-ui-date-input:nth-child(2) input') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('blur'));
    harness.detectChanges();
}

describe('Statistics page', () => {
    it('blocks export on both the menu and the handler until the period matches the header', async () => {
        const { getSummary, exportDiary } = setup();
        const harness = await RouterTestingHarness.create('/statistics?range=week');
        const button = element(harness.routeNativeElement, 'fd-ui-button[icon="download"] button') as HTMLButtonElement;
        const facade = harness.routeDebugElement?.injector.get(StatisticsFacade);
        expect(button.disabled).toBe(false);
        const pending = new Subject<StatisticsSummary>();
        getSummary.mockReturnValueOnce(pending);
        await harness.navigateByUrl('/statistics?range=year');
        expect(button.disabled).toBe(true);
        facade?.exportDiary('csv');
        facade?.exportDiary('pdf');
        expect(exportDiary).not.toHaveBeenCalled();
        pending.next(blank);
        pending.complete();
        harness.detectChanges();
        expect(button.disabled).toBe(false);
        facade?.exportDiary('pdf');
        expect(exportDiary).toHaveBeenCalledOnce();
    });

    it('hides stale results when the selected period changes', async () => {
        const { getSummary } = setup();
        const first = new Subject<StatisticsSummary>();
        const second = new Subject<StatisticsSummary>();
        getSummary.mockReturnValueOnce(first);
        const harness = await RouterTestingHarness.create(initial);
        const host = harness.routeNativeElement;
        expect(element(host, 'fd-page-skeleton').querySelectorAll('fd-skeleton').length).toBeGreaterThan(0);
        first.next(blank);
        first.complete();
        harness.detectChanges();
        const overview = element(host, 'fd-statistics-overview-card');
        expect(host?.querySelector('fd-page-skeleton')).toBeNull();
        getSummary.mockReturnValueOnce(second);
        await harness.navigateByUrl('/statistics?range=month');
        expect(host?.querySelector('.report')).toBeNull();
        expect(element(host, '[aria-busy="true"] [inert] fd-page-skeleton')).toBeInstanceOf(HTMLElement);
        second.next(blank);
        second.complete();
        harness.detectChanges();
        expect(host?.querySelector('fd-page-skeleton')).toBeNull();
        expect(element(host, '.report fd-statistics-overview-card')).not.toBe(overview);
    });

    it('retains even an empty report when refreshing the same period', async () => {
        const { getSummary } = setup();
        const harness = await RouterTestingHarness.create(initial);
        const host = harness.routeNativeElement;
        const overview = element(host, '.report fd-statistics-overview-card');
        const pending = new Subject<StatisticsSummary>();
        getSummary.mockReturnValueOnce(pending);
        harness.routeDebugElement?.injector.get(StatisticsFacade).reload();
        harness.detectChanges();
        expect(element(host, '[aria-busy="true"] .report fd-statistics-overview-card')).toBe(overview);
        expect(overview.closest('[inert]')).toBeNull();
        expect(host?.querySelector('fd-page-skeleton')).toBeNull();
        pending.next(blank);
        pending.complete();
        harness.detectChanges();
        expect(host?.querySelector('[aria-busy="true"] .report')).toBeNull();
        expect(element(host, '.report fd-statistics-overview-card')).toBe(overview);
    });
});

describe('Statistics custom date navigation', () => {
    it('preserves a draft across metric changes but replaces it when navigating to different dates', async () => {
        const { getSummary } = setup();
        const harness = await RouterTestingHarness.create(initial);
        const host = harness.routeNativeElement;
        element(host, 'fd-statistics-period [role="radio"][value="custom"]').click();
        harness.detectChanges();
        enterEndDate(harness, '01/10/2025');
        const endDate = (): string => (element(host, '.dates fd-ui-date-input:nth-child(2) input') as HTMLInputElement).value;

        await harness.navigateByUrl(`${initial}&nutritionTab=protein`);
        expect(harness.routeDebugElement?.injector.get(StatisticsFacade).report().metric).toBe('protein');
        expect(endDate()).toBe('01/10/2025');
        expect(TestBed.inject(Router).url).toContain('dateTo=2025-01-09');
        expect(getSummary).toHaveBeenCalledTimes(2);

        await harness.navigateByUrl('/statistics?range=custom&dateFrom=2025-01-03&dateTo=2025-01-08&nutritionTab=protein');
        expect(endDate()).toBe('01/08/2025');
        expect(getSummary.mock.calls[2]?.[0].bodyDateTo).toBe('2025-01-08');
    });

    it('keeps visible dates and the full navigation step through URL changes and back navigation', async () => {
        setup();
        TestBed.overrideProvider(CurrentLocalDayService, { useValue: { today: signal(new Date('2025-01-12T00:00:00')) } });
        const harness = await RouterTestingHarness.create(initial);
        const router = TestBed.inject(Router);
        const moveAsync = async (selector: string): Promise<void> => {
            element(harness.routeNativeElement, `.header-period fd-ui-button:${selector} button`).click();
            harness.detectChanges();
            await harness.fixture.whenStable();
        };
        await moveAsync('last-child');
        const clipped = router.url;
        expect(router.parseUrl(clipped).queryParams).toEqual({
            range: 'custom',
            dateFrom: '2025-01-10',
            dateTo: '2025-01-12',
            stepDays: '7',
        });
        await harness.navigateByUrl('/statistics?range=month');
        await harness.navigateByUrl(`${clipped}&nutritionTab=water`);
        await moveAsync('first-child');
        expect(router.parseUrl(router.url).queryParams).toEqual({
            range: 'custom',
            dateFrom: '2025-01-03',
            dateTo: '2025-01-09',
            nutritionTab: 'water',
        });
    });
});

describe('Statistics custom dates', () => {
    it('uses a single period group and restores the preset after cancelling the custom range', async () => {
        const { getSummary } = setup();
        const harness = await RouterTestingHarness.create('/statistics?range=week');
        const host = harness.routeNativeElement;
        const period = element(host, 'fd-statistics-period');
        const week = element(period, '[role="radio"][value="week"]');
        const custom = element(period, '[role="radio"][value="custom"]');
        expect(week.parentElement).toBe(custom.parentElement);
        custom.click();
        harness.detectChanges();
        expect(custom.getAttribute('aria-checked')).toBe('true');
        element(period, '.actions fd-ui-button:first-child button').click();
        harness.detectChanges();
        expect(week.getAttribute('aria-checked')).toBe('true');
        expect(period.querySelector('.dates')).toBeNull();
        expect(getSummary).toHaveBeenCalledTimes(2);
    });

    it.each([
        { value: '', error: 'STATISTICS.DATES.REQUIRED' },
        { value: '01/02/2025', error: 'STATISTICS.DATES.ORDER' },
        { value: '01/05/2026', error: 'STATISTICS.PERIOD_TOO_LONG' },
    ])('keeps the last valid report when a draft fails with $error', async ({ value, error }) => {
        const { getSummary } = setup();
        const harness = await RouterTestingHarness.create(initial);
        const host = harness.routeNativeElement;
        element(host, '.header-period fd-ui-button:nth-child(2) button').click();
        harness.detectChanges();
        enterEndDate(harness, value);
        expect(element(host, 'fd-statistics-period [role="alert"]').textContent).toContain(error);
        const apply = element(host, '.actions fd-ui-button:last-child button') as HTMLButtonElement;
        expect(apply.disabled).toBe(true);
        apply.click();
        harness.detectChanges();
        expect(TestBed.inject(Router).url).toBe(initial);
        expect(getSummary).toHaveBeenCalledTimes(2);
        enterEndDate(harness, '01/10/2025');
        expect(apply.disabled).toBe(false);
        expect(getSummary).toHaveBeenCalledTimes(2);
    });

    it('keeps custom dates in a draft until apply and shares the applied dates with the URL and export', async () => {
        const { getSummary, exportDiary } = setup();
        const harness = await RouterTestingHarness.create(initial);
        const host = harness.routeNativeElement;
        const open = (): void => {
            element(host, 'fd-statistics-period [role="radio"][value="custom"]').click();
            harness.detectChanges();
        };
        open();
        expect(host?.querySelectorAll('.dates fd-ui-date-input')).toHaveLength(2);
        element(host, '.actions fd-ui-button:first-child button').click();
        harness.detectChanges();
        expect(host?.querySelector('.dates')).toBeNull();
        expect(getSummary).toHaveBeenCalledTimes(2);
        open();
        enterEndDate(harness, '01/10/2025');
        expect(getSummary).toHaveBeenCalledTimes(2);
        element(host, '.actions fd-ui-button:last-child button').click();
        harness.detectChanges();
        await harness.fixture.whenStable();
        const facade = harness.routeDebugElement?.injector.get(StatisticsFacade);
        expect(getSummary.mock.calls[2]?.[0].bodyDateTo).toBe('2025-01-10');
        expect(TestBed.inject(Router).url).toContain('dateTo=2025-01-10');
        facade?.exportDiary('csv');
        expect(exportDiary).toHaveBeenCalledWith(
            expect.objectContaining({ dateTo: new Date('2025-01-11T00:00:00').toISOString(), dateToExclusive: true }),
        );
    });
});

describe('Statistics report recovery and navigation', () => {
    it('restores a linked interval and metric and reuses both reports on metric-only navigation', async () => {
        const { getSummary } = setup();
        const link = '/statistics?range=week&periodOffset=-1&nutritionTab=water';
        const harness = await RouterTestingHarness.create(link);
        const facade = harness.routeDebugElement?.injector.get(StatisticsFacade);
        expect(facade?.periodOffset()).toBe(-1);
        expect(facade?.report().metric).toBe('water');
        await harness.navigateByUrl('/statistics?range=week&periodOffset=-1&nutritionTab=fiber');
        expect(facade?.report().metric).toBe('fiber');
        await harness.navigateByUrl(link);
        expect(facade?.report().metric).toBe('water');
        expect(facade?.periodOffset()).toBe(-1);
        expect(getSummary).toHaveBeenCalledTimes(2);
    });

    it('supports retry and opens help with accessible controls', async () => {
        const { getSummary } = setup();
        getSummary.mockReturnValueOnce(throwError(() => new Error('Offline')));
        const harness = await RouterTestingHarness.create(initial);
        const host = harness.routeNativeElement;
        const start = vi.spyOn(TestBed.inject(FdTourService), 'start').mockReturnValue(true);
        element(host, '[data-tour-id="statistics-tour-help"] button').click();
        expect(start).toHaveBeenCalledOnce();
        element(host, 'fd-error-state button').click();
        harness.detectChanges();
        expect(getSummary.mock.calls[1]?.[0]).toEqual(getSummary.mock.calls[0]?.[0]);
        expect(host?.querySelector('fd-error-state')).toBeNull();
    });
    it('blocks oversized links, then recovers through a supported preset', async () => {
        const { getSummary } = setup();
        const harness = await RouterTestingHarness.create('/statistics?range=custom&dateFrom=2021-01-01&dateTo=2025-01-01');
        expect(getSummary).not.toHaveBeenCalled();
        expect(element(harness.routeNativeElement, 'fd-ui-inline-alert:not([hidden])')).toBeTruthy();
        await harness.navigateByUrl('/statistics?range=week');
        expect(getSummary).toHaveBeenCalledTimes(2);
    });
});

describe('Period actions', () => {
    it('retains the selected preset on reselect and closes a custom draft when choosing another preset', async () => {
        setup();
        const harness = await RouterTestingHarness.create('/statistics?range=week');
        const period = element(harness.routeNativeElement, 'fd-statistics-period');
        element(period, '[value="week"]').click();
        harness.detectChanges();
        expect(period.querySelector('.dates')).toBeNull();
        element(period, '[value="custom"]').click();
        harness.detectChanges();
        expect(period.querySelector('.dates')).toBeInstanceOf(HTMLElement);
        element(period, '[value="month"]').click();
        harness.detectChanges();
        expect(period.querySelector('.dates')).toBeNull();
        expect(harness.routeDebugElement?.injector.get(StatisticsFacade).selectedRange()).toBe('month');
    });

    it('rejects applying a future period supplied in the URL', async () => {
        const { getSummary } = setup();
        const harness = await RouterTestingHarness.create('/statistics?range=custom&dateFrom=2099-01-01&dateTo=2099-01-02');
        const period = element(harness.routeNativeElement, 'fd-statistics-period');
        element(period, '[value="custom"]').click();
        harness.detectChanges();
        expect(element(period, '[role="alert"]').textContent).toContain('STATISTICS.DATES.FUTURE');
        element(period, '.actions fd-ui-button:last-child').click();
        harness.detectChanges();
        expect(period.querySelector('.dates')).toBeInstanceOf(HTMLElement);
        expect(getSummary).not.toHaveBeenCalled();
    });

    it('exports the visible range from the CSV menu item', async () => {
        const { exportDiary } = setup();
        const harness = await RouterTestingHarness.create(initial);
        element(harness.routeNativeElement, 'fd-ui-button[icon="download"] button').click();
        harness.detectChanges();
        await harness.fixture.whenStable();
        element(document.body, '[role="menuitem"]').click();
        expect(exportDiary).toHaveBeenCalledOnce();
    });
});
