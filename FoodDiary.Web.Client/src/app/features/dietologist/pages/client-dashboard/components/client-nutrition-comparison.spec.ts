import { type ComponentRef, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';
import { FdUiTrendChartComponent } from 'fd-ui-kit';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { nutritionSnapshotFixture } from '../../../../../../testing/nutrition-details.fixtures';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { DEFAULT_DIETOLOGIST_PERMISSIONS } from '../../../../../shared/models/dietologist.data';
import { calendarDate } from '../../../../../shared/models/semantics/date-value';
import { ViewportService } from '../../../../../shared/platform/viewport.service';
import { DEFAULT_CLIENT_VALUE_FORMATTING } from '../../../lib/client-value-formatting';
import type { ClientPeriodComparison } from '../../../lib/dietologist-dashboard.data';
import { createClient } from '../../clients/dietologist-clients-lib/dietologist-clients.test-data';
import { compareNutrition } from '../client-dashboard-lib/client-nutrition-comparison';
import { nutritionDays } from '../client-dashboard-lib/client-nutrition-days';
import { ClientDashboardSummaryCardComponent } from './client-dashboard-summary-card';
import { ClientNutritionTrendComponent } from './client-nutrition-trend';
import { ClientNutritionWeekComponent } from './client-nutrition-week';
import { ClientPeriodMetricsComponent } from './client-period-metrics';

const client = createClient({ permissions: DEFAULT_DIETOLOGIST_PERMISSIONS });
const from = '2026-10-22';
const to = '2026-10-28';
const previousDays = ['15', '16', '17', '18', '19', '20', '21'].map(day => ({
    calendarDate: calendarDate(`2026-10-${day}`),
    calories: 200,
    hasMeals: true,
}));
const metrics = { weight: null, waist: null, hydration: null, fasting: null };
const previous: ClientPeriodComparison = {
    previousFrom: calendarDate('2026-10-15'),
    previousTo: calendarDate('2026-10-21'),
    days: previousDays,
    averageProteins: 8,
    averageFats: 4,
    averageCarbs: 0,
    averageFiber: 0,
    currentMetrics: metrics,
    previousMetrics: metrics,
};
const snapshot = nutritionSnapshotFixture([], {
    weeklyCalories: [
        { date: from, calories: 0, hasMeals: true },
        { date: to, calories: 200, hasMeals: true },
    ],
    comparison: previous,
});

function setup(comparison: ClientPeriodComparison = previous): {
    fixture: ComponentFixture<ClientDashboardSummaryCardComponent>;
    ref: ComponentRef<ClientDashboardSummaryCardComponent>;
    root: HTMLElement;
    open: Mock;
    chart: FdUiTrendChartComponent;
} {
    const fixture = TestBed.createComponent(ClientDashboardSummaryCardComponent);
    const ref = fixture.componentRef;
    const root = fixture.nativeElement as HTMLElement;
    ref.setInput('client', client);
    ref.setInput('snapshot', { ...snapshot, comparison });
    ref.setInput('dateFrom', from);
    ref.setInput('dateTo', to);
    ref.setInput('comparePrevious', true);
    const open = vi.fn();
    ref.instance.daySelected.subscribe(open);
    fixture.detectChanges();
    const chart = fixture.debugElement.query(By.directive(FdUiTrendChartComponent)).componentInstance as FdUiTrendChartComponent;
    return { fixture, ref, root, open, chart };
}

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [...provideTranslateTesting(), { provide: ViewportService, useValue: { isMobile: signal(false) } }],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
        DIETOLOGIST_NUTRITION: {
            COMPARE: { DAYS: '{{count}} of {{total}} days', EMPTY: 'No food for {{period}}', PARTIAL: 'Partial coverage' },
        },
        GENERAL: { UNITS: { KCAL: 'kcal' } },
    });
    translate.use('en');
});

describe('Nutrition comparison navigation and incomplete data', () => {
    it('keeps the selected day through comparison refreshes and resets it for another range', () => {
        const { ref, fixture, chart, root } = setup();
        ref.setInput('dateFrom', '2026-10-15');
        fixture.detectChanges();
        const back = root.querySelector('fd-client-nutrition-week button') as HTMLButtonElement;
        back.click();
        fixture.detectChanges();
        const selected = (): string | undefined => chart.categories().find(day => day.highlighted === true)?.label;
        const earlier = selected();
        expect(earlier).toContain('21');
        for (const compare of [false, true]) {
            ref.setInput('comparePrevious', compare);
            ref.setInput('snapshot', { ...snapshot, weeklyCalories: [...snapshot.weeklyCalories] });
            fixture.detectChanges();
            expect(selected()).toBe(earlier);
        }
        ref.setInput('dateFrom', from);
        fixture.detectChanges();
        expect(selected()).toContain('28');
    });

    it('keeps known values and omits misleading changes when either period contains incomplete meals', () => {
        const { root, ref, fixture, chart } = setup({
            ...previous,
            days: previousDays.map(day => ({ ...day, hasIncompleteCaloriesOrMacros: true })),
        });
        const checkPartial = (): void => {
            expect(root.querySelector('.incomplete:not([hidden])')).not.toBeNull();
            expect(root.querySelectorAll('fd-client-nutrition-averages .period')).toHaveLength(2);
            expect(root.querySelector('.difference')?.textContent.trim()).toBe('—');
            expect(chart.categories()[0]?.ariaLabel).toContain('INCOMPLETE_DAY');
        };
        checkPartial();
        const partial = { date: from, hasMeals: true, calories: 0, hasIncompleteCaloriesOrMacros: true };
        ref.setInput('snapshot', { ...snapshot, weeklyCalories: [partial] });
        fixture.detectChanges();
        checkPartial();
        ref.setInput('comparePrevious', false);
        fixture.detectChanges();
        expect(root.querySelector('.average')?.textContent).toContain('0*');
        ref.setInput('dateFrom', to);
        fixture.detectChanges();
        expect(root.querySelector('.incomplete:not([hidden])')).toBeNull();
    });
});

describe('Nutrition period comparison in the client overview', () => {
    it('compares calories and grams and clears the extra columns when disabled', () => {
        const { root, ref, chart, fixture } = setup();
        const averages = root.querySelector('fd-client-nutrition-averages');
        expect(averages?.textContent).toContain('2 of 7 days');
        expect(averages?.textContent).toContain('7 of 7 days');
        expect(averages?.textContent).toContain('−100');
        expect(averages?.textContent).toContain('−50%');
        expect(root.querySelector('.notice')).toBeNull();
        expect(root.querySelector('.difference')?.textContent).toContain('+2');
        expect(chart.comparisonValues()).toEqual(previousDays.map(d => d.calories));
        expect(chart.categories()[0]?.ariaLabel).toContain('15');
        const toggle = root.querySelector('fd-ui-checkbox input');
        if (!(toggle instanceof HTMLInputElement)) {
            throw new Error('Missing comparison toggle');
        }
        const toggled = vi.fn();
        ref.instance.comparePrevious.subscribe(toggled);
        toggle.click();
        expect(toggled).toHaveBeenCalledWith(false);
        ref.setInput('comparePrevious', false);
        fixture.detectChanges();
        expect(chart.comparisonValues()).toBeNull();
        expect(root.querySelector('fd-client-nutrition-averages')).toBeNull();
        expect(root.querySelector('.nutrients--compare')).toBeNull();
    });

    it('keeps bars selectable without navigating and opens the chosen diary day explicitly', () => {
        const { root, fixture, open } = setup();
        const day = root.querySelector('fd-ui-trend-chart button');
        if (!(day instanceof HTMLButtonElement)) {
            throw new Error('Missing first date');
        }
        day.click();
        fixture.detectChanges();
        expect(open).not.toHaveBeenCalled();
        expect(root.querySelector('.readout')?.textContent).toContain('0 kcal');
        expect(root.querySelector('.readout')?.textContent).toContain('200 kcal');
        const diary = root.querySelector('fd-client-nutrition-trend fd-ui-button button');
        if (!(diary instanceof HTMLButtonElement)) {
            throw new Error('Missing diary button');
        }
        diary.click();
        expect(open).toHaveBeenCalledWith(from);
    });

    it('keeps recorded zero and missing dates separate and suppresses percentages with a zero baseline', () => {
        const { root, chart } = setup({
            ...previous,
            days: [
                { calendarDate: calendarDate('2026-10-21'), hasMeals: false, calories: 500 },
                { calendarDate: calendarDate('2026-10-16'), hasMeals: true, calories: 0 },
            ],
        });
        expect(chart.comparisonValues()).toEqual([null, 0, null, null, null, null, null]);
        expect(root.querySelector('.notice')?.textContent).toContain('Partial coverage');
        expect(root.querySelector('.averages')?.textContent).toContain('1 of 7 days');
        expect(root.querySelector('.averages')?.textContent).toContain('+100');
        expect(root.querySelector('.averages')?.textContent).not.toContain('%');
    });
    it('renders the current period alone when comparison has no meals and respects access revocation', () => {
        const { root, ref, fixture, chart } = setup({ ...previous, days: [] });
        expect(chart.comparisonValues()).toBeNull();
        expect(root.querySelector('.notice')?.textContent).toContain('No food for');
        expect(root.querySelector('.averages')?.textContent).toContain('100');
        expect(root.querySelector('.nutrients--compare')).toBeNull();
        ref.setInput('snapshot', snapshot);
        ref.setInput('client', createClient({ permissions: { ...client.permissions, shareMeals: false, shareGoals: false } }));
        fixture.detectChanges();
        expect(root.querySelector('fd-client-nutrition-trend fd-ui-button')).toBeNull();
        expect(chart.referenceValue()).toBeNull();
        expect(root.querySelector('.track:not(.track--inactive)')).toBeNull();
        ref.setInput('client', createClient({ permissions: { ...client.permissions, shareStatistics: false } }));
        fixture.detectChanges();
        expect(root.querySelector('fd-client-nutrition-trend')).toBeNull();
        expect(root.querySelector('.nutrients--compare')).toBeNull();
        expect(root.querySelector('fd-ui-checkbox:not([hidden])')).toBeInstanceOf(HTMLElement);
    });
});

describe('Calendar alignment', () => {
    it('aligns a nine-day range by ordinal date before slicing, rejecting stale periods', () => {
        const prior = { ...previous, previousFrom: calendarDate('2026-10-13') };
        const days = nutritionDays(from, '2026-10-30', [], 'en');
        const result = compareNutrition(days, prior, 'en', DEFAULT_CLIENT_VALUE_FORMATTING);
        expect(result?.byDay.get(from)?.key).toBe('2026-10-13');
        expect(result?.byDay.get('2026-10-24')?.key).toBe('2026-10-15');
        expect(result?.byDay.get('2026-10-30')?.key).toBe('2026-10-21');
        expect(result?.change).toBeNull();
        expect(result?.notice).toBe('DIETOLOGIST_NUTRITION.COMPARE.CURRENT_EMPTY');
        expect(compareNutrition(days, previous, 'en', DEFAULT_CLIENT_VALUE_FORMATTING)).toBeNull();
        expect(
            compareNutrition(days, { ...prior, previousTo: calendarDate('2026-10-20') }, 'en', DEFAULT_CLIENT_VALUE_FORMATTING),
        ).toBeNull();
    });

    it('shows distinct calendar years when comparing two year-long periods', () => {
        const days = nutritionDays('2026-01-01', '2026-12-31', [], 'en');
        const prior = { ...previous, previousFrom: calendarDate('2025-01-01'), previousTo: calendarDate('2025-12-31'), days: [] };
        const result = compareNutrition(days, prior, 'en', DEFAULT_CLIENT_VALUE_FORMATTING);
        expect(result?.currentLabel).toContain('2026');
        expect(result?.previousLabel).toContain('2025');
    });
});

describe('Nutrition chart period boundaries', () => {
    it('labels both years, shows the empty current period, and respects dates with different calorie targets', () => {
        const prior = {
            ...previous,
            previousFrom: calendarDate('2025-12-30'),
            previousTo: calendarDate('2025-12-31'),
            days: [{ calendarDate: calendarDate('2025-12-31'), hasMeals: true, calories: 1700 }],
        };
        const { fixture, ref, root, chart } = setup();
        ref.setInput('dateFrom', '2026-01-01');
        ref.setInput('dateTo', '2026-01-02');
        const firstGoal = 1800;
        const secondGoal = 1500;
        ref.setInput('snapshot', {
            ...snapshot,
            comparison: prior,
            weeklyCalories: [
                { date: '2026-01-01', hasMeals: false, calories: 0, calorieGoal: firstGoal },
                { date: '2026-01-02', hasMeals: false, calories: 0, calorieGoal: secondGoal },
            ],
        });
        fixture.detectChanges();
        expect(root.querySelector('.period .average')?.textContent).toBe('—');
        expect(root.querySelector('.readout')?.textContent).toContain('2025');
        expect(root.querySelector('.readout')?.textContent).toContain('2026');
        expect(chart.categories()[1]?.ariaLabel).toContain('2025');
        expect(chart.categories()[1]?.ariaLabel).toContain('2026');
        expect(chart.referenceValues()).toEqual([firstGoal, secondGoal]);
        ref.setInput('client', createClient({ permissions: { ...client.permissions, shareGoals: false } }));
        fixture.detectChanges();
        expect(chart.referenceValues()).toBeNull();
        expect(chart.referenceValue()).toBeNull();
    });

    it('discards a stale selection after a refresh removes all chart points', () => {
        const fixture = TestBed.createComponent(ClientNutritionTrendComponent);
        const ref = fixture.componentRef;
        const selected = vi.fn();
        ref.instance.daySelected.subscribe(selected);
        ref.setInput('days', nutritionDays(from, to, [], 'en'));
        ref.setInput('selectedDay', 'out-of-range');
        ref.setInput('canOpen', true);
        fixture.detectChanges();
        const chart = fixture.debugElement.query(By.directive(FdUiTrendChartComponent)).componentInstance as FdUiTrendChartComponent;
        expect(chart.categories().at(-1)?.highlighted).toBe(true);
        ref.setInput('days', []);
        fixture.detectChanges();
        chart.categorySelected.emit(0);
        expect(chart.categories()).toEqual([]);
        expect(selected).not.toHaveBeenCalled();
    });

    it('renders no range for an empty week and does not emit an absent navigation date', () => {
        const fixture = TestBed.createComponent(ClientNutritionWeekComponent);
        const ref = fixture.componentRef;
        const root = fixture.nativeElement as HTMLElement;
        const changed = vi.fn();
        ref.instance.changeWeek.subscribe(changed);
        ref.setInput('week', { days: [] });
        fixture.detectChanges();
        expect(root.querySelector('[aria-live]')?.textContent).toBe('');
        const previousButton = root.querySelector('fd-ui-button');
        expect(previousButton).toBeInstanceOf(HTMLElement);
        previousButton?.dispatchEvent(new Event('click'));
        expect(changed).not.toHaveBeenCalled();
    });
});

describe('Client comparison metrics', () => {
    it('shows both periods for shared history and clears the card for an invalid range', () => {
        const fixture = TestBed.createComponent(ClientPeriodMetricsComponent);
        const ref = fixture.componentRef;
        const root = fixture.nativeElement as HTMLElement;
        ref.setInput('permissions', client.permissions);
        ref.setInput('dateFrom', from);
        ref.setInput('dateTo', to);
        ref.setInput('comparison', {
            ...previous,
            previousMetrics: { ...metrics, weight: { average: 73, count: 2 } },
            currentMetrics: { ...metrics, weight: { average: 72, count: 1 } },
        });
        fixture.detectChanges();
        expect(root.textContent).toContain('CLIENT_PERIODS.DATES');
        expect(root.querySelector('.delta')?.textContent).toContain('−1');
        ref.setInput('dateFrom', '2026-11-01');
        fixture.detectChanges();
        expect(root.querySelector('.periods')).toBeNull();
    });
});
