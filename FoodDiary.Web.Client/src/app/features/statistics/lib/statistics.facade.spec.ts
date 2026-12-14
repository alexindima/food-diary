import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { ExportService } from '../../../shared/api/export.service';
import { UserService } from '../../../shared/api/user.service';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';
import { StatisticsService } from '../api/statistics.service';
import type { AggregatedStatistics, StatisticsMeasurements, StatisticsSummary } from '../models/statistics.data';
import { StatisticsFacade } from './statistics.facade';

const FIRST_TOTAL_CALORIES = 1800;
const USER_HEIGHT_CM = 180;
const RETRY_TOTAL_CALORIES = 2200;
const SECOND_WEIGHT_AVERAGE = 77.1;
const SECOND_WAIST_AVERAGE = 83.4;
const DEFAULT_WEIGHT_AVERAGE = 75.3;
const DEFAULT_WAIST_AVERAGE = 82.1;

const today = signal(new Date());
let facade: StatisticsFacade;
let statisticsService: {
    getSummary: ReturnType<typeof vi.fn<StatisticsService['getSummary']>>;
    getBodyMeasurements: ReturnType<typeof vi.fn<StatisticsService['getBodyMeasurements']>>;
};
let userService: { user: ReturnType<typeof signal<{ height: number } | null>> };
let exportService: { exportDiary: ReturnType<typeof vi.fn> };
let currentLanguage: string;
let languageChanges: Subject<unknown>;
let translateService: {
    instant: ReturnType<typeof vi.fn>;
    getCurrentLang: ReturnType<typeof vi.fn>;
    getFallbackLang: ReturnType<typeof vi.fn>;
    onLangChange: Subject<unknown>;
};

beforeEach(() => {
    today.set(new Date());
    statisticsService = {
        getSummary: vi.fn<StatisticsService['getSummary']>().mockReturnValue(of(createStatisticsSummary(FIRST_TOTAL_CALORIES))),
        getBodyMeasurements: vi.fn<StatisticsService['getBodyMeasurements']>().mockReturnValue(of(createStatisticsMeasurements())),
    };
    userService = {
        user: signal({ height: USER_HEIGHT_CM }),
    };
    exportService = {
        exportDiary: vi.fn().mockReturnValue(of(void 0)),
    };
    currentLanguage = 'en';
    languageChanges = new Subject<unknown>();
    translateService = {
        instant: vi.fn((key: string) => `${currentLanguage}:${key}`),
        getCurrentLang: vi.fn(() => currentLanguage),
        getFallbackLang: vi.fn(() => 'en'),
        onLangChange: languageChanges,
    };

    TestBed.configureTestingModule({
        providers: [
            StatisticsFacade,
            { provide: CurrentLocalDayService, useValue: { today } },
            { provide: StatisticsService, useValue: statisticsService },
            { provide: UserService, useValue: userService },
            { provide: ExportService, useValue: exportService },
            { provide: TranslateService, useValue: translateService },
        ],
    });

    facade = TestBed.inject(StatisticsFacade);
});

describe('StatisticsFacade loading', () => {
    it('preserves a URL-restored custom period and rejects more than 366 inclusive calendar days before loading or exporting', () => {
        facade.selectedRange.set('custom');
        facade.customRangeModel.set({ range: { start: new Date('2024-01-01T00:00:00'), end: new Date('2024-12-31T00:00:00') } });
        facade.initialize();
        TestBed.tick();

        expect(facade.currentRange().start).toEqual(new Date('2024-01-01T00:00:00'));
        expect(facade.periodValidationError()).toBeNull();
        expect(statisticsService.getSummary).toHaveBeenCalledOnce();

        facade.customRangeModel.set({ range: { start: new Date('2024-01-01T00:00:00'), end: new Date('2025-01-01T00:00:00') } });
        TestBed.tick();
        facade.exportDiary('csv');
        expect(facade.periodValidationError()).toBe('STATISTICS.PERIOD_TOO_LONG');
        expect(statisticsService.getSummary).toHaveBeenCalledOnce();
        expect(exportService.exportDiary).not.toHaveBeenCalled();

        facade.customRangeModel.set({ range: { start: new Date('2024-01-01T00:00:00'), end: new Date('2024-12-31T00:00:00') } });
        TestBed.tick();
        expect(facade.periodValidationError()).toBeNull();
        expect(statisticsService.getSummary).toHaveBeenCalledTimes(2);
    });

    it('loads nutrition and body summaries in one request and reuses bootstrapped user profile', () => {
        facade.initialize();
        TestBed.tick();

        expect(statisticsService.getSummary).toHaveBeenCalledOnce();
        expect(statisticsService.getSummary).toHaveBeenCalledWith(
            expect.objectContaining({ timeZoneId: new Intl.DateTimeFormat().resolvedOptions().timeZone }),
            expect.any(HttpContext),
        );
        expect(facade.userProfile()).toEqual({ height: USER_HEIGHT_CM });
        expect(facade.chartStatisticsData()?.calories).toEqual([FIRST_TOTAL_CALORIES]);
        expect(facade.hasStatisticsResponse()).toBe(true);
        expect(facade.weightSummaryPoints()).toHaveLength(1);
        expect(facade.waistSummaryPoints()).toHaveLength(1);
    });

    it('reloads aggregated data when the selected range changes', () => {
        facade.initialize();
        TestBed.tick();
        statisticsService.getSummary.mockClear();

        facade.changeRange('month');
        TestBed.tick();

        expect(statisticsService.getSummary).toHaveBeenCalledTimes(1);
        expect(facade.selectedRange()).toBe('month');
    });

    it('keeps predefined ranges independent from custom range form changes', () => {
        facade.initialize();
        TestBed.tick();

        const currentRange = facade.currentRange();

        facade.customRangeModel.set({
            range: {
                start: new Date('2026-02-01T00:00:00Z'),
                end: new Date('2026-02-28T00:00:00Z'),
            },
        });
        TestBed.tick();

        expect(facade.currentRange()).toBe(currentRange);
    });
});

describe('StatisticsFacade stale requests', () => {
    it('cancels the stale summary request after the range changes', async () => {
        const requests = setupStaleRangeRequests();

        facade.initialize();
        TestBed.tick();
        expect(requests.firstSummary$.observed).toBe(true);
        facade.changeRange('month');
        TestBed.tick();
        expect(requests.firstSummary$.observed).toBe(false);

        completeLatestRangeRequests(requests);
        completeStaleRangeRequests(requests);

        expect(facade.chartStatisticsData()?.calories).toEqual([RETRY_TOTAL_CALORIES]);
        await vi.waitFor(() => {
            expect(facade.hasBodyData()).toBe(true);
        });
        expect(facade.dashboardCardsView().body.weight).toMatchObject({ current: SECOND_WEIGHT_AVERAGE, measurementCount: 1 });
        expect(facade.dashboardCardsView().body.waist).toMatchObject({ current: SECOND_WAIST_AVERAGE, measurementCount: 1 });
        expect(facade.weightSummaryPoints()).toEqual([
            {
                startDate: calendarDate('2026-04-02T00:00:00Z'),
                endDate: calendarDate('2026-04-02T23:59:59Z'),
                averageWeightKg: SECOND_WEIGHT_AVERAGE,
            },
        ]);
        expect(facade.waistSummaryPoints()).toEqual([
            {
                startDate: calendarDate('2026-04-02T00:00:00Z'),
                endDate: calendarDate('2026-04-02T23:59:59Z'),
                averageCircumferenceCm: SECOND_WAIST_AVERAGE,
            },
        ]);
    });
});

describe('StatisticsFacade calendar rollover', () => {
    it.each(['csv', 'pdf'] as const)('aligns the loaded week with %s export after local midnight', format => {
        today.set(new Date('2026-12-13T23:59:59'));
        facade.initialize();
        TestBed.tick();
        expect(facade.currentRange().end).toEqual(today());
        today.set(new Date('2026-12-14T00:00:00'));
        TestBed.tick();
        expect(statisticsService.getSummary).toHaveBeenCalledTimes(2);
        expect(facade.appliedRange()).toEqual(facade.currentRange());
        facade.reload();
        TestBed.tick();
        facade.exportDiary(format);
        expect(exportService.exportDiary).toHaveBeenCalledWith(
            expect.objectContaining({
                format,
                dateFrom: new Date('2026-12-08T00:00:00').toISOString(),
                dateTo: new Date('2026-12-15T00:00:00').toISOString(),
                dateToExclusive: true,
            }),
        );
    });
    it('exports the visible report while the next day is still loading', () => {
        today.set(new Date('2026-12-13T23:59:59'));
        facade.initialize();
        TestBed.tick();
        statisticsService.getSummary.mockReturnValueOnce(new Subject<never>());
        today.set(new Date('2026-12-14T00:00:00'));
        TestBed.tick();

        expect(statisticsService.getSummary).toHaveBeenCalledTimes(2);
        facade.exportDiary('csv');
        expect(exportService.exportDiary).toHaveBeenCalledWith(
            expect.objectContaining({
                dateFrom: new Date('2026-12-07T00:00:00').toISOString(),
                dateTo: new Date('2026-12-14T00:00:00').toISOString(),
                dateToExclusive: true,
            }),
        );
    });

    it('keeps a custom period fixed as the day changes', () => {
        facade.selectedRange.set('custom');
        const range = { start: new Date('2026-12-01T00:00:00'), end: new Date('2026-12-06T00:00:00') };
        facade.customRangeModel.set({ range });
        facade.initialize();
        TestBed.tick();
        today.set(new Date('2026-12-14T00:00:00'));
        TestBed.tick();
        expect(facade.currentRange()).toEqual(range);
        expect(statisticsService.getSummary).toHaveBeenCalledTimes(1);
    });
});

describe('StatisticsFacade export', () => {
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

    it('reports HTTP export failure and resets it only when a new retry is accepted', () => {
        const failedExport = new Subject<void>();
        const retriedExport = new Subject<void>();
        exportService.exportDiary.mockReturnValueOnce(failedExport).mockReturnValueOnce(retriedExport);

        facade.exportDiary('csv');
        failedExport.error(new HttpErrorResponse({ status: 422, statusText: 'Unprocessable Entity' }));
        expect(facade.exportError()).toBe(true);
        expect(facade.exportingFormat()).toBeNull();

        facade.exportDiary('pdf');
        expect(facade.exportError()).toBe(false);
        expect(facade.exportingFormat()).toBe('pdf');
        facade.exportDiary('csv');
        expect(exportService.exportDiary).toHaveBeenCalledTimes(2);
        retriedExport.next();
        retriedExport.complete();
        expect(facade.exportingFormat()).toBeNull();
        expect(facade.exportError()).toBe(false);
    });
});

describe('StatisticsFacade errors', () => {
    it('exports the selected year after its report fails and discards a previously loaded week', () => {
        today.set(new Date('2026-12-13T12:00:00'));
        facade.initialize();
        TestBed.tick();
        expect(facade.hasStatisticsResponse()).toBe(true);
        statisticsService.getSummary.mockReturnValueOnce(throwError(() => new Error('load failed')));

        facade.changeRange('year');
        TestBed.tick();

        expect(facade.selectedRange()).toBe('year');
        expect(facade.hasLoadError()).toBe(true);
        expect(facade.appliedRange()).toBeNull();
        facade.exportDiary('pdf');
        expect(exportService.exportDiary).toHaveBeenCalledWith(
            expect.objectContaining({
                dateFrom: new Date('2025-12-14T00:00:00').toISOString(),
                dateTo: new Date('2026-12-14T00:00:00').toISOString(),
                dateToExclusive: true,
            }),
        );
    });

    it('marks load error when aggregated statistics request fails', () => {
        statisticsService.getSummary.mockReturnValueOnce(throwError(() => new Error('load failed')));

        facade.initialize();
        TestBed.tick();

        expect(facade.hasLoadError()).toBe(true);
        expect(facade.chartStatisticsData()).toBeNull();
    });

    it('reload retries after a failed aggregated statistics request', () => {
        statisticsService.getSummary
            .mockReturnValueOnce(throwError(() => new Error('load failed')))
            .mockReturnValueOnce(of(createStatisticsSummary(RETRY_TOTAL_CALORIES)));

        facade.initialize();
        TestBed.tick();

        expect(facade.hasLoadError()).toBe(true);

        facade.reload();
        TestBed.tick();

        expect(facade.hasLoadError()).toBe(false);
        expect(facade.chartStatisticsData()?.calories).toEqual([RETRY_TOTAL_CALORIES]);
    });
});

describe('StatisticsFacade chart projections', () => {
    it('starts without measurements and keeps a waist-only report available after the first request', async () => {
        const summary$ = new Subject<StatisticsSummary>();
        statisticsService.getSummary.mockReturnValueOnce(summary$);
        statisticsService.getBodyMeasurements.mockReturnValueOnce(of(createStatisticsMeasurements(null, DEFAULT_WAIST_AVERAGE)));
        TestBed.tick();

        expect(statisticsService.getSummary).not.toHaveBeenCalled();
        expect(facade.hasStatisticsData()).toBe(false);
        expect(facade.weightSummaryPoints()).toEqual([]);
        expect(facade.waistSummaryPoints()).toEqual([]);
        expect(facade.dashboardCardsView().body.weight).toMatchObject({ current: null, change: null, measurementCount: 0 });
        expect(facade.dashboardCardsView().body.waist).toMatchObject({ current: null, change: null, measurementCount: 0 });

        facade.initialize();
        TestBed.tick();
        facade.initialize();
        TestBed.tick();

        expect(statisticsService.getSummary).toHaveBeenCalledOnce();
        expect(facade.hasStatisticsResponse()).toBe(false);
        expect(facade.hasBodyData()).toBe(false);

        summary$.next({
            ...createStatisticsSummary(FIRST_TOTAL_CALORIES),
            nutrition: [],
            weight: [],
        });
        summary$.complete();

        expect(facade.hasStatisticsResponse()).toBe(true);
        expect(facade.hasStatisticsData()).toBe(false);
        await vi.waitFor(() => {
            expect(facade.hasBodyData()).toBe(true);
        });
        expect(facade.dashboardCardsView().days).toEqual([]);
        expect(facade.dashboardCardsView().body.weight.points).toEqual([]);
        expect(facade.dashboardCardsView().body.waist.points).toMatchObject([{ value: DEFAULT_WAIST_AVERAGE }]);
    });

    it('relabels annual nutrition and body charts for a language change without refreshing the report', async () => {
        const summary = createStatisticsSummary(FIRST_TOTAL_CALORIES);
        const date = new Date('2026-04-15T12:00:00Z');
        summary.nutrition = summary.nutrition.map(bucket => ({ ...bucket, dateFrom: date, dateTo: date }));
        summary.weight = [{ ...requiredItem(summary.weight, 0), startDate: calendarDate('2026-04-15') }];
        summary.waist = [{ ...requiredItem(summary.waist, 0), startDate: calendarDate('2026-04-15') }];
        statisticsService.getSummary.mockReturnValueOnce(of(summary));
        facade.selectedRange.set('year');

        facade.initialize();
        TestBed.tick();

        expect(facade.hasStatisticsData()).toBe(true);
        expect(facade.dashboardCardsView().days).toMatchObject([{ label: 'Apr', calories: FIRST_TOTAL_CALORIES }]);
        await vi.waitFor(() => {
            expect(facade.dashboardCardsView().body.weight.points).toEqual([{ label: 'Apr', value: DEFAULT_WEIGHT_AVERAGE }]);
        });

        currentLanguage = 'ru';
        languageChanges.next({ lang: currentLanguage });
        TestBed.tick();

        expect(requiredItem(facade.dashboardCardsView().days, 0).label).toMatch(/^Апр\.?$/u);
        expect(requiredItem(facade.dashboardCardsView().body.waist.points, 0).label).toMatch(/^Апр\.?$/u);
        expect(statisticsService.getSummary).toHaveBeenCalledOnce();
    });
});

describe('StatisticsFacade custom date editing', () => {
    it('keeps the applied report while a date is cleared and fetches only after restoring both endpoints', () => {
        facade.initialize();
        TestBed.tick();
        facade.changeRange('custom');
        TestBed.tick();
        const previous = facade.appliedRange();
        statisticsService.getSummary.mockClear();
        const start = new Date('2026-04-10T12:00:00');
        const end = new Date('2026-04-15T12:00:00');

        facade.customRangeForm.range().value.set({ start, end: null });
        TestBed.tick();

        expect(statisticsService.getSummary).not.toHaveBeenCalled();
        expect(facade.appliedRange()).toBe(previous);

        facade.customRangeForm.range().value.set({ start, end });
        TestBed.tick();

        expect(statisticsService.getSummary).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ bodyDateFrom: '2026-04-10', bodyDateTo: '2026-04-15' }),
            expect.any(HttpContext),
        );
        expect(facade.appliedRange()).toEqual({ start, end });
    });

    it('repopulates both dates when leaving an unfinished custom period', () => {
        facade.initialize();
        TestBed.tick();
        facade.changeRange('custom');
        TestBed.tick();
        facade.customRangeForm.range().value.set({ start: null, end: new Date('2026-04-15T12:00:00') });
        TestBed.tick();
        statisticsService.getSummary.mockClear();

        facade.changeRange('year');
        TestBed.tick();

        expect(facade.selectedRange()).toBe('year');
        expect(facade.customRangeForm.range().value()?.start).toBeInstanceOf(Date);
        expect(facade.customRangeForm.range().value()?.end).toBeInstanceOf(Date);
        expect(statisticsService.getSummary).toHaveBeenCalledOnce();
    });
});

function createStatisticsResponse(totalCalories: number): AggregatedStatistics[] {
    return [
        {
            dateFrom: new Date('2026-04-01T00:00:00Z'),
            dateTo: new Date('2026-04-01T23:59:59Z'),
            totalCalories,
            averageProteins: 120,
            averageFats: 70,
            averageCarbs: 160,
            averageFiber: 20,
            totalProteins: 120,
            totalFats: 70,
            totalCarbs: 160,
            totalFiber: 20,
        },
    ];
}

function createStatisticsSummary(
    totalCalories: number,
    averageWeightKg = DEFAULT_WEIGHT_AVERAGE,
    averageCircumferenceCm = DEFAULT_WAIST_AVERAGE,
): StatisticsSummary {
    return {
        nutrition: createStatisticsResponse(totalCalories),
        weight: [{ startDate: calendarDate('2026-04-01T00:00:00Z'), endDate: calendarDate('2026-04-01T23:59:59Z'), averageWeightKg }],
        waist: [{ startDate: calendarDate('2026-04-01T00:00:00Z'), endDate: calendarDate('2026-04-01T23:59:59Z'), averageCircumferenceCm }],
    };
}

function createStatisticsMeasurements(
    weight: number | null = DEFAULT_WEIGHT_AVERAGE,
    waist = DEFAULT_WAIST_AVERAGE,
): StatisticsMeasurements {
    return {
        weightMeasurements: { first: weight, last: weight, count: weight === null ? 0 : 1 },
        waistMeasurements: { first: waist, last: waist, count: 1 },
    };
}

type StaleRangeRequests = {
    firstSummary$: Subject<StatisticsSummary>;
    secondSummary$: Subject<StatisticsSummary>;
};

function setupStaleRangeRequests(): StaleRangeRequests {
    const requests = {
        firstSummary$: new Subject<StatisticsSummary>(),
        secondSummary$: new Subject<StatisticsSummary>(),
    };
    statisticsService.getSummary.mockReturnValueOnce(requests.firstSummary$).mockReturnValueOnce(requests.secondSummary$);
    statisticsService.getBodyMeasurements
        .mockReturnValueOnce(of(createStatisticsMeasurements()))
        .mockReturnValueOnce(of(createStatisticsMeasurements(SECOND_WEIGHT_AVERAGE, SECOND_WAIST_AVERAGE)));

    return requests;
}

function completeLatestRangeRequests(requests: StaleRangeRequests): void {
    const summary = createStatisticsSummary(RETRY_TOTAL_CALORIES, SECOND_WEIGHT_AVERAGE, SECOND_WAIST_AVERAGE);
    summary.weight[0] = {
        ...requiredItem(summary.weight, 0),
        startDate: calendarDate('2026-04-02T00:00:00Z'),
        endDate: calendarDate('2026-04-02T23:59:59Z'),
    };
    summary.waist[0] = {
        ...requiredItem(summary.waist, 0),
        startDate: calendarDate('2026-04-02T00:00:00Z'),
        endDate: calendarDate('2026-04-02T23:59:59Z'),
    };
    requests.secondSummary$.next(summary);
    requests.secondSummary$.complete();
    TestBed.tick();
}

function completeStaleRangeRequests(requests: StaleRangeRequests): void {
    requests.firstSummary$.next(createStatisticsSummary(FIRST_TOTAL_CALORIES));
    requests.firstSummary$.complete();
    TestBed.tick();
}
