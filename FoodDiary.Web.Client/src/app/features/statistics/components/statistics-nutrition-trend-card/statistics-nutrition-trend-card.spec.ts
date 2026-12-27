import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FdUiTrendChartComponent } from 'fd-ui-kit';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { addCalendarDays, getDateRangeDayCount } from '../../lib/statistics-data-mapper';
import type { StatisticsReport } from '../../models/statistics-report';
import { statisticsBucketFixture, statisticsReportFixture } from '../../testing/statistics-report.fixture';
import { StatisticsNutritionTrendCardComponent } from './statistics-nutrition-trend-card';
import { trendCategories } from './statistics-trend-data';

const CALORIE_MAXIMUM = 3000;
const MONTH_DAYS = 31;
const day = statisticsBucketFixture();
const empty = statisticsBucketFixture({
    values: { calories: null, protein: null, fat: null, carbs: null, fiber: null, water: null },
    goals: { calories: null, protein: null, fat: null, carbs: null, fiber: null, water: null },
    tracked: 0,
});

function setup(
    props: Partial<StatisticsReport> = {},
    loading = false,
): {
    fixture: ComponentFixture<StatisticsNutritionTrendCardComponent>;
    root: HTMLElement;
    component: StatisticsNutritionTrendCardComponent;
} {
    TestBed.configureTestingModule({
        imports: [StatisticsNutritionTrendCardComponent],
        providers: [provideTranslateTesting()],
    });
    const fixture = TestBed.createComponent(StatisticsNutritionTrendCardComponent);
    fixture.componentRef.setInput('data', statisticsReportFixture(props));
    fixture.componentRef.setInput('loading', loading);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return { fixture, root, component: fixture.componentInstance };
}

function getChart(fixture: ComponentFixture<StatisticsNutritionTrendCardComponent>): FdUiTrendChartComponent {
    return fixture.debugElement.query(By.directive(FdUiTrendChartComponent)).injector.get(FdUiTrendChartComponent);
}

describe('StatisticsNutritionTrendCardComponent', () => {
    it('shows the loading layout without interactive controls', () => {
        const { root } = setup({}, true);
        expect(root.querySelector('fd-skeleton')).toBeTruthy();
        expect(root.querySelector('button,input')).toBeNull();
    });

    it('passes metric, chart type, comparison, selection and back actions to the report', () => {
        const { root, component } = setup({ drilled: true, buckets: [day, empty] });
        const actions = vi.fn<(value?: unknown) => void>();
        component.metricChange.subscribe(actions);
        component.modeChange.subscribe(actions);
        component.compareChange.subscribe(actions);
        component.selectBucket.subscribe(actions);
        component.back.subscribe(actions);
        const controls = [
            '.trend-metrics fd-ui-button:nth-child(2) button',
            '.trend-modes fd-ui-button:last-child button',
            'input[type="checkbox"]',
            'fd-ui-trend-chart button:last-child',
            '.trend-back button',
        ];
        for (const selector of controls) {
            const control = root.querySelector<HTMLElement>(selector);
            expect(control).toBeTruthy();
            control?.click();
        }
        expect(actions.mock.calls.map(([value]) => value)).toEqual(['macros', 'line', true, 1, undefined]);
    });

    it('shows comparison only when meaningful and no highlighted day in mean mode', () => {
        const { root, fixture } = setup({ mean: true, metric: 'macros' });
        expect(root.querySelector('fd-ui-checkbox')?.hasAttribute('hidden')).toBe(true);
        expect(root.querySelector('fd-ui-trend-chart button[aria-pressed="true"]')).toBeNull();
        fixture.componentRef.setInput('data', statisticsReportFixture({ metric: 'water', comparisonAvailable: false }));
        fixture.detectChanges();
        expect(root.querySelector<HTMLInputElement>('input[type="checkbox"]')?.disabled).toBe(true);
        expect(root.querySelector('fd-ui-trend-chart button[aria-pressed="true"]')?.getAttribute('aria-label')).toContain(
            'GENERAL.UNITS.ML',
        );
    });

    it('switches between weekday and previous period summaries', () => {
        const { root, fixture } = setup({ weekends: { days: 2, tracked: 1, average: day.values.calories } });
        expect(root.querySelector('.summaries')?.textContent).toContain('STATISTICS.TREND.WEEKENDS');
        fixture.componentRef.setInput('data', statisticsReportFixture({ compare: true }));
        fixture.detectChanges();
        expect(root.querySelector('.summaries')?.textContent).toContain('STATISTICS.TREND.PREVIOUS');
        expect(getChart(fixture).comparisonValues()).toEqual([day.previous.calories]);
    });
});

describe('Statistics trend selection', () => {
    it('moves in bucket order, including empty dates, and respects the boundary', () => {
        const { root, component } = setup({ buckets: [day, empty] });
        const select = vi.fn<(value: number) => void>();
        component.selectBucket.subscribe(select);
        const arrows = root.querySelectorAll<HTMLButtonElement>('fd-statistics-trend-selection button');
        expect(arrows).toHaveLength(2);
        expect(arrows[0]?.disabled).toBe(true);
        arrows[1]?.click();
        expect(select).toHaveBeenCalledWith(1);
    });

    it('matches the previous day to the full report even after drilling into a week', () => {
        const reportLength = 90;
        const { root } = setup({
            drilled: true,
            compare: true,
            overall: { ...day, days: reportLength, start: addCalendarDays(day.end, 1 - reportLength) },
        });
        const earlier = addCalendarDays(day.start, -reportLength);
        const header = root.querySelector('.selection__reference');
        expect(header?.textContent).toContain(String(earlier.getDate()));
        expect(header?.textContent).toMatch(/Sep|сент/iu);
        expect(root.querySelector('.selection__delta strong')?.textContent).toContain('+50');
    });

    it('keeps an explicit zero reference, while a missing comparison stays empty', () => {
        const selected = { ...day, previous: empty.values, goals: { ...day.goals, calories: 0 } };
        const { root, fixture } = setup({ selected });
        const reference = root.querySelector('.selection__reference strong');
        expect(reference?.textContent).toContain('0 GENERAL.UNITS.KCAL');
        fixture.componentRef.setInput('data', statisticsReportFixture({ compare: true, selected }));
        fixture.detectChanges();
        expect(reference?.textContent).toContain('STATISTICS.TREND.EMPTY');
        expect(root.querySelector('.selection__delta strong')?.textContent.trim()).toBe('—');
    });

    it('shows three gram readings in line mode and hides daily arrows for an average', () => {
        const { root } = setup({ mean: true, mode: 'line', metric: 'macros' });
        const readings = root.querySelectorAll('.selection__grams strong');
        expect([...readings].map(item => item.querySelector('span:last-child')?.textContent.trim())).toEqual([
            '110 GENERAL.UNITS.G',
            '60 GENERAL.UNITS.G',
            '230 GENERAL.UNITS.G',
        ]);
        expect(root.querySelector('.selection__macros')?.textContent).toContain('GENERAL.UNITS.G');
        expect(root.querySelectorAll('fd-statistics-trend-selection fd-ui-button[hidden]')).toHaveLength(2);
    });
});

describe('Statistics calorie targets', () => {
    it('shows a zero calorie target even when all other targets are missing', () => {
        const zero = statisticsBucketFixture({ goals: { ...day.goals, calories: 0 } });
        const { fixture, root } = setup({ buckets: [empty, zero] });
        const chart = getChart(fixture);
        expect(chart.referenceValues()).toEqual([null, 0]);
        expect(root.querySelector('.trend__targets path')?.getAttribute('d')).toBe('M50,100H100');
        expect(requiredItem(chart.categories(), 1).ariaLabel).toContain('STATISTICS.TREND.GOAL 0 GENERAL.UNITS.KCAL');
    });
});

describe('Statistics data for the shared trend chart', () => {
    it('scales stacked macros to actual energy and keeps series colors when switching to grams', () => {
        const { fixture } = setup({ metric: 'macros' });
        const chart = getChart(fixture);
        expect(chart.mode()).toBe('bars');
        expect(chart.axisUnit()).toBe('GENERAL.UNITS.KCAL');
        const segments = requiredItem(chart.categories(), 0).values;
        const total = segments.reduce((sum, item) => sum + (item.value ?? 0), 0);
        expect(total).toBeCloseTo(day.values.calories ?? 0);
        expect(chart.referenceValues()).toEqual([day.goals.calories]);
        fixture.componentRef.setInput('data', statisticsReportFixture({ metric: 'macros', mode: 'line', buckets: [day, empty] }));
        fixture.detectChanges();
        expect(chart.multipleLines()).toBe(true);
        expect(chart.axisUnit()).toBe('GENERAL.UNITS.G');
        expect(chart.referenceValues()).toBeNull();
        const points = requiredItem(chart.categories(), 0).values;
        expect(points.map(item => item.value)).toEqual([day.values.protein, day.values.fat, day.values.carbs]);
        expect(points.map(item => item.color)).toEqual(segments.map(item => item.color));
        expect(requiredItem(chart.categories(), 1).values.map(item => item.value)).toEqual([null, null, null]);
    });

    it('retains all daily goals and comparison values, distinguishing missing from zero', () => {
        const zero = statisticsBucketFixture({
            values: { ...day.values, calories: 0 },
            goals: { ...day.goals, calories: CALORIE_MAXIMUM },
            previous: { ...day.previous, calories: null },
        });
        const { fixture } = setup({ mode: 'line', compare: true, buckets: [day, empty, zero] });
        const chart = getChart(fixture);
        expect(chart.referenceValues()).toEqual([day.goals.calories, null, CALORIE_MAXIMUM]);
        expect(chart.comparisonValues()).toEqual([day.previous.calories, empty.previous.calories, null]);
        expect(chart.categories().map(column => requiredItem(column.values, 0).value)).toEqual([day.values.calories, null, 0]);
        expect(requiredItem(chart.categories(), 1).ariaLabel).toContain('STATISTICS.TREND.EMPTY');
        expect(requiredItem(chart.categories(), 1).ariaLabel).toContain('NUTRITION_TREND.NO_GOAL');
        expect(chart.connectReferenceGaps()).toBe(true);
    });
});

describe('Statistics trend date labels', () => {
    it('labels each day and marks a new month in a dense range', () => {
        const buckets = Array.from({ length: MONTH_DAYS }, (_, index) => {
            const start = addCalendarDays(day.start, index);
            return { ...day, start, end: start };
        });
        const report = statisticsReportFixture({ buckets, selectedIndex: 1 });
        const { categories, dense } = trendCategories(report, 'ru', key => key);
        expect(dense).toBe(true);
        expect(categories.filter(item => item.label !== '')).toHaveLength(MONTH_DAYS);
        expect(categories.map(item => item.label)).toEqual(expect.arrayContaining(['22.12', '31', '01.01', '2', '21.01']));
        expect(requiredItem(categories, 1).highlighted).toBe(true);
        expect(requiredItem(categories, 1).ariaLabel).toContain('23 дек. 2026');
    });

    it('distinguishes both Decembers at the ends of a rolling year', () => {
        const buckets = ['2025-12-27', '2026-01-01', '2026-12-01'].map(date => {
            const start = new Date(`${date}T00:00:00`);
            return { ...day, start, end: start };
        });
        const report = statisticsReportFixture({ grain: 'month', buckets });
        const { categories } = trendCategories(report, 'en', key => key);
        expect(categories.map(item => item.label)).toEqual(['Dec ’25', 'Jan', 'Dec ’26']);
    });

    it('supplies compact start dates for all fortnight buckets, including partial ones', () => {
        const starts = '06-27 07-06 07-20 08-03 08-17 08-31 09-14 09-28 10-12 10-26 11-09 11-23 12-07 12-21'.split(' ');
        const buckets = starts.map((date, index) => {
            const start = new Date(`2026-${date}T00:00:00`);
            const end = addCalendarDays(new Date(`2026-${starts[index + 1] ?? '12-28'}T00:00:00`), -1);
            return { ...day, start, end, days: getDateRangeDayCount({ start, end }) };
        });
        const report = statisticsReportFixture({ grain: 'fortnight', buckets });
        const { categories } = trendCategories(report, 'ru', key => key);
        expect(categories.map(item => item.label)).toEqual(starts.map(date => date.split('-').reverse().join('.')));
        expect(requiredItem(categories, 0).ariaLabel).toMatch(/27 июн.*5 июл. 2026/u);
    });

    it('localizes week starts and preserves both years in the accessible name', () => {
        const range = { start: new Date('2026-12-28T00:00:00'), end: new Date('2027-01-03T00:00:00') };
        const bucket = { ...day, ...range, days: getDateRangeDayCount(range) };
        const report = statisticsReportFixture({ grain: 'week', buckets: [bucket] });
        const { categories } = trendCategories(report, 'en', key => key);
        const column = requiredItem(categories, 0);
        expect(column.label).toBe('12/28');
        expect(column.ariaLabel).toMatch(/Dec 28, 2026.*Jan 3, 2027/u);
    });

    it('retains weekday labels for short ranges and short month names for yearly views', () => {
        const daily = trendCategories(statisticsReportFixture(), 'ru', key => key);
        const monthly = trendCategories(statisticsReportFixture({ grain: 'month' }), 'en', key => key);
        expect(requiredItem(daily.categories, 0).label).toBe('Вт\n22');
        expect(requiredItem(monthly.categories, 0).label).toBe('Dec');
    });
});

it('leaves a missing macro at zero and preserves the full logged energy when making stacked bars', () => {
    const bucket = { ...day, values: { ...day.values, fat: null, carbs: null } };
    const report = statisticsReportFixture({ metric: 'macros', buckets: [bucket] });
    const { categories } = trendCategories(report, 'en', key => key);
    expect(requiredItem(categories, 0).values.map(segment => segment.value)).toEqual([day.values.calories, 0, 0]);
    expect(trendCategories({ ...report, buckets: [] }, 'en', key => key).categories).toEqual([]);
});
