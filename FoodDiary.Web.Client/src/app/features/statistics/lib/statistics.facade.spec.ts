import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ExportService } from '../../../shared/api/export.service';
import { UserService } from '../../../shared/api/user.service';
import { BrowserStorageService } from '../../../shared/platform/browser-storage.service';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';
import { StatisticsService } from '../api/statistics.service';
import type { StatisticsSummary } from '../models/statistics.data';
import { StatisticsFacade } from './statistics.facade';

const WEEK_DAYS = 7;
const today = signal(new Date('2026-12-13T00:00:00'));
const summary: StatisticsSummary = { nutrition: [], weight: [], waist: [], days: [] };
const getSummary = vi.fn<StatisticsService['getSummary']>();
const exportService = { exportDiary: vi.fn() };
const prefs = new Map<string, string>();
const user = signal<{ timeZoneId?: string } | null>(null);
let facade: StatisticsFacade;
beforeEach(() => {
    today.set(new Date('2026-12-13T00:00:00'));
    user.set(null);
    prefs.clear();
    prefs.set('userId', 'test-id');
    getSummary.mockReset().mockReturnValue(of(summary));
    exportService.exportDiary.mockReset().mockReturnValue(of(undefined));
    TestBed.configureTestingModule({
        providers: [
            StatisticsFacade,
            { provide: StatisticsService, useValue: { getSummary } },
            { provide: ExportService, useValue: exportService },
            { provide: UserService, useValue: { user } },
            { provide: CurrentLocalDayService, useValue: { today } },
            {
                provide: BrowserStorageService,
                useValue: {
                    getItem: (_: string, key: string): string | null => prefs.get(key) ?? null,
                    setItem: (_: string, key: string, value: string): void => {
                        prefs.set(key, value);
                    },
                },
            },
            {
                provide: TranslateService,
                useValue: {
                    getCurrentLang: (): string => 'en',
                    getFallbackLang: (): string => 'en',
                    instant: (key: string): string => key,
                },
            },
        ],
    });
    facade = TestBed.inject(StatisticsFacade);
});
describe('Daily reports', () => {
    it('loads the selected period first and then the previous equal period once', () => {
        facade.changeRange('week');
        facade.initialize();
        facade.initialize();
        TestBed.tick();
        expect(getSummary.mock.calls.map(([query]) => [query.bodyDateFrom, query.bodyDateTo, query.quantizationDays])).toEqual([
            ['2026-12-07', '2026-12-13', 1],
            ['2026-11-30', '2026-12-06', 1],
        ]);
        expect(facade.report().comparisonAvailable).toBe(true);
        facade.changeNutritionTab('water');
        facade.mode.set('line');
        facade.customRangeModel.set({ range: { start: today(), end: today() } });
        TestBed.tick();
        expect(getSummary).toHaveBeenCalledTimes(2);
        expect(prefs.get('fd_statistics_mode:test-id')).toBe('line');
        expect(facade.preferredRange()).toBe('week');
        prefs.set('impersonationContext', 'active');
        expect(facade.preferredRange()).toBe('month');
    });
    it('keeps comparison failures separate from the current report', () => {
        getSummary.mockReturnValueOnce(of(summary)).mockReturnValueOnce(throwError(() => new Error('previous')));
        facade.initialize();
        TestBed.tick();
        expect(facade.hasLoadError()).toBe(false);
        expect(facade.report().comparisonAvailable).toBe(false);
        expect(facade.hasStatisticsResponse()).toBe(true);
    });
    it('keeps a custom range stable across midnight and rejects oversized and future ranges', () => {
        const start = new Date('2026-01-01T00:00:00');
        facade.applyCustom({ start, end: today() });
        facade.initialize();
        TestBed.tick();
        today.set(new Date('2026-12-14T00:00:00'));
        TestBed.tick();
        expect(getSummary).toHaveBeenCalledTimes(2);
        facade.applyCustom({ start: new Date('2024-01-01'), end: today() });
        TestBed.tick();
        expect(facade.periodValidationError()).toBe('STATISTICS.PERIOD_TOO_LONG');
        facade.exportDiary('csv');
        expect(exportService.exportDiary).not.toHaveBeenCalled();
        facade.applyCustom({ start, end: new Date('2026-12-31') });
        TestBed.tick();
        expect(facade.periodValidationError()).toBe('STATISTICS.DATES.FUTURE');
        expect(getSummary).toHaveBeenCalledTimes(2);
    });
});
describe('Statistics refresh and selection', () => {
    it('cancels superseded requests and retries only the new period after a failure', () => {
        const old = new Subject<StatisticsSummary>();
        getSummary.mockReturnValueOnce(old).mockReturnValueOnce(throwError(() => new Error('load')));
        facade.initialize();
        TestBed.tick();
        expect(old.observed).toBe(true);
        facade.changeRange('year');
        TestBed.tick();
        expect(old.observed).toBe(false);
        expect(facade.hasLoadError()).toBe(true);
        expect(facade.appliedRange()).toBeNull();
        facade.reload();
        TestBed.tick();
        expect(facade.hasLoadError()).toBe(false);
        expect(facade.appliedRange()).toEqual(facade.currentRange());
        expect(getSummary.mock.calls[1]?.[0]).toEqual(getSummary.mock.calls[2]?.[0]);
    });
    it('preserves the selected interval on return and resets drill-down on a period change', () => {
        facade.changeRange('quarter');
        facade.initialize();
        TestBed.tick();
        facade.selectBucket(2);
        facade.drill();
        expect(facade.report().grain).toBe('day');
        facade.mean(true);
        expect(facade.report().selected.days).toBe(WEEK_DAYS);
        facade.back();
        expect(facade.report().selectedIndex).toBe(2);
        facade.move(-1);
        expect(facade.report().selectedIndex).toBe(1);
        facade.drill();
        facade.shift(-1);
        TestBed.tick();
        expect(facade.report().drilled).toBe(false);
        expect(facade.canGoForward()).toBe(true);
        facade.shift(1);
        TestBed.tick();
        expect(facade.canGoForward()).toBe(false);
    });
});
describe('Calendar boundaries', () => {
    it('retains the full step after a custom interval is shortened at today and clears it for a new selection', () => {
        const initial = { start: new Date('2026-12-03T00:00:00'), end: new Date('2026-12-09T00:00:00') };
        facade.applyCustom(initial);
        facade.shift(1);
        expect(facade.currentRange()).toEqual({ start: new Date('2026-12-10T00:00:00'), end: today() });
        expect(facade.canGoForward()).toBe(false);
        facade.shift(-1);
        expect(facade.currentRange()).toEqual(initial);
        facade.shift(1);
        today.set(new Date('2026-12-14T00:00:00'));
        facade.shift(1);
        expect(facade.currentRange()).toEqual({ start: new Date('2026-12-10T00:00:00'), end: today() });
        facade.applyCustom({ start: new Date('2026-12-12T00:00:00'), end: today() });
        facade.shift(-1);
        expect(facade.currentRange()).toEqual({ start: new Date('2026-12-09T00:00:00'), end: new Date('2026-12-11T00:00:00') });
    });
    it('waits for a rollover before exporting the dates shown in the header', () => {
        facade.changeRange('week');
        facade.initialize();
        TestBed.tick();
        const pending = new Subject<StatisticsSummary>();
        getSummary.mockReturnValueOnce(pending);
        today.set(new Date('2026-12-14T00:00:00'));
        facade.exportDiary('pdf');
        TestBed.tick();
        expect(facade.isLoading()).toBe(true);
        facade.exportDiary('csv');
        expect(exportService.exportDiary).not.toHaveBeenCalled();
        pending.next(summary);
        pending.complete();
        TestBed.tick();
        facade.exportDiary('csv');
        expect(exportService.exportDiary).toHaveBeenCalledWith(
            expect.objectContaining({
                dateFrom: new Date('2026-12-08T00:00:00').toISOString(),
                dateTo: new Date('2026-12-15T00:00:00').toISOString(),
                dateToExclusive: true,
            }),
        );
    });
    it('loads and exports the same calendar dates using the profile zone even across DST', () => {
        user.set({ timeZoneId: 'America/New_York' });
        const date = new Date('2025-03-09T00:00:00');
        facade.applyCustom({ start: date, end: date });
        facade.initialize();
        TestBed.tick();
        expect(getSummary.mock.calls[0]?.[0]).toMatchObject({
            dateFrom: new Date('2025-03-09T05:00:00Z'),
            bodyDateFrom: '2025-03-09',
            timeZoneId: 'America/New_York',
        });
        facade.exportDiary('pdf');
        expect(exportService.exportDiary).toHaveBeenCalledWith(
            expect.objectContaining({
                dateFrom: '2025-03-09T05:00:00.000Z',
                dateTo: '2025-03-10T04:00:00.000Z',
                timeZoneId: 'America/New_York',
            }),
        );
    });
});
describe('StatisticsFacade export', () => {
    it('keeps export available during a refresh of the same dates and zone', () => {
        facade.initialize();
        TestBed.tick();
        getSummary.mockReturnValueOnce(new Subject<StatisticsSummary>());
        facade.reload();
        TestBed.tick();
        expect(facade.isLoading()).toBe(true);
        facade.exportDiary('pdf');
        expect(exportService.exportDiary).toHaveBeenCalledOnce();
    });

    it('exports current date range and tracks exporting format', () => {
        facade.initialize();
        TestBed.tick();

        facade.exportDiary('csv');
        TestBed.tick();

        expect(exportService.exportDiary).toHaveBeenCalledWith(
            expect.objectContaining({
                format: 'csv',
                locale: 'en',
            }),
        );
        expect(facade.exportingFormat()).toBeNull();
    });

    it('skips export while another export is in progress', () => {
        exportService.exportDiary.mockReturnValueOnce(new Subject<void>());

        facade.initialize();
        TestBed.tick();
        facade.exportDiary('pdf');
        facade.exportDiary('csv');

        expect(exportService.exportDiary).toHaveBeenCalledTimes(1);
        expect(facade.exportingFormat()).toBe('pdf');
    });

    it('reports HTTP export failure in a temporary toast and accepts a fresh export', () => {
        facade.initialize();
        TestBed.tick();
        const failedExport = new Subject<void>();
        const retriedExport = new Subject<void>();
        exportService.exportDiary.mockReturnValueOnce(failedExport).mockReturnValueOnce(retriedExport);

        facade.exportDiary('csv');
        failedExport.error(new HttpErrorResponse({ status: 422, statusText: 'Unprocessable Entity' }));
        const toasts = TestBed.inject(FdUiToastService);
        expect(toasts.toasts()).toMatchObject([{ message: 'STATISTICS.EXPORT_FAILED', appearance: 'negative' }]);
        expect(toasts.toasts()[0]?.duration).toBeGreaterThan(0);
        expect(facade.exportingFormat()).toBeNull();

        facade.exportDiary('pdf');
        expect(facade.exportingFormat()).toBe('pdf');
        facade.exportDiary('csv');
        expect(exportService.exportDiary).toHaveBeenCalledTimes(2);
        retriedExport.next();
        retriedExport.complete();
        expect(facade.exportingFormat()).toBeNull();
        expect(toasts.toasts()).toHaveLength(1);
    });
});

describe('Report navigation boundaries', () => {
    it('keeps the current week and selected day when navigation has no destination', () => {
        facade.changeRange('week');
        facade.changeNutritionTab('distribution');
        facade.initialize();
        TestBed.tick();
        expect(facade.report().metric).toBe('macros');
        facade.selectBucket(0);
        facade.move(-1);
        facade.drill();
        facade.shift(1);
        facade.retryComparison();
        TestBed.tick();
        expect(facade.periodOffset()).toBe(0);
        expect(facade.report()).toMatchObject({ selectedIndex: 0, drilled: false });
        expect(getSummary).toHaveBeenCalledTimes(2);
    });

    it('steps back from an unconfigured custom period using the displayed dates', () => {
        facade.changeRange('custom');
        const start = facade.currentRange().start;
        facade.shift(-1);
        expect(facade.currentRange().end.getTime()).toBeLessThan(start.getTime());
    });

    it('renders only today before a future range can be loaded', () => {
        const tomorrow = new Date('2026-12-14T00:00:00');
        facade.applyCustom({ start: tomorrow, end: tomorrow });
        expect(facade.report().overall.start).toEqual(today());
        expect(facade.periodValidationError()).toBe('STATISTICS.DATES.FUTURE');
        expect(getSummary).not.toHaveBeenCalled();
    });
});

it('restores the chart mode on returning to statistics for the same account', () => {
    prefs.set('fd_statistics_mode:test-id', 'line');
    const restored = TestBed.runInInjectionContext(() => new StatisticsFacade());
    expect(restored.mode()).toBe('line');
});
