import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { assert, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { StatisticsReport } from '../../models/statistics-report';
import { statisticsBucketFixture, statisticsReportFixture } from '../../testing/statistics-report.fixture';
import { StatisticsMealStructureCardComponent } from './statistics-meal-structure-card';

const MEAL_CATEGORY_COUNT = 5;
const PLACEHOLDER_COUNT = 9;
const MACRO_COUNT = 3;
const FULL_SHARE = 100;

function setup(
    overrides: Partial<StatisticsReport> = {},
    loading = false,
): { root: HTMLElement; fixture: ComponentFixture<StatisticsMealStructureCardComponent> } {
    TestBed.configureTestingModule({ imports: [StatisticsMealStructureCardComponent], providers: [provideTranslateTesting()] });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
        GENERAL: { UNITS: { G: 'g', KCAL: 'kcal', ML: 'ml' } },
        STATISTICS: { PANELS: { COUNT: '{{count}} of {{total}} days' } },
    });
    translate.use('en');
    const fixture = TestBed.createComponent(StatisticsMealStructureCardComponent);
    fixture.componentRef.setInput('data', statisticsReportFixture(overrides));
    fixture.componentRef.setInput('loading', loading);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return { root, fixture };
}

describe('StatisticsMealStructureCardComponent', () => {
    it('shows meal amounts, daily navigation and a day/average switch in a stable card', () => {
        const { root, fixture } = setup({ buckets: [statisticsBucketFixture(), statisticsBucketFixture()] });
        expect(root.querySelectorAll('.part')).toHaveLength(MEAL_CATEGORY_COUNT);
        expect(root.querySelector('.part')?.textContent).toContain('450 kcal');
        expect(root.querySelector('.detail__comparison')?.textContent).toContain('−100 kcal');
        const move = vi.fn();
        const mean = vi.fn();
        fixture.componentInstance.move.subscribe(move);
        fixture.componentInstance.meanChange.subscribe(mean);
        const buttons = root.querySelectorAll<HTMLButtonElement>('.detail__header button');
        expect(requiredItem(buttons, 0).disabled).toBe(true);
        requiredItem(buttons, 1).click();
        expect(move).toHaveBeenCalledWith(1);
        requiredItem(root.querySelectorAll<HTMLButtonElement>('[role="radio"]'), 1).click();
        expect(mean).toHaveBeenCalledWith(true);
    });
});

describe('Statistics meal detail references', () => {
    it('shows no goal or delta for a day without a calorie target', () => {
        const day = statisticsBucketFixture();
        const { root } = setup({ selected: { ...day, goals: { ...day.goals, calories: null } } });
        expect(root.querySelector('.detail__comparison')?.textContent.trim()).toBe('NUTRITION_TREND.NO_GOAL');
    });
    it('keeps the previous period as the reference when that day is missing, and preserves a recorded zero', () => {
        const day = statisticsBucketFixture();
        const selected = { ...day, previous: { ...day.previous, calories: null } };
        const { root, fixture } = setup({ compare: true, selected });
        const comparison = root.querySelector('.detail__comparison');
        assert.exists(comparison);
        expect(comparison.querySelector('span')?.textContent.trim()).toBe('STATISTICS.PANELS.NO_PREVIOUS');
        expect(comparison.querySelector('.detail__previous-date')?.textContent).toBe('Dec 21');
        expect(comparison.querySelectorAll('strong')).toHaveLength(0);

        fixture.componentRef.setInput(
            'data',
            statisticsReportFixture({
                compare: true,
                selected: { ...day, previous: { ...day.previous, calories: 0 } },
            }),
        );
        fixture.detectChanges();
        expect(comparison.textContent).toContain('STATISTICS.PANELS.PREVIOUS 0 kcal');
        expect(comparison.querySelector('strong')?.textContent).toContain('+1,900 kcal');

        fixture.componentRef.setInput('data', statisticsReportFixture({ selected }));
        fixture.detectChanges();
        expect(comparison.textContent).toContain('STATISTICS.PANELS.GOAL');
        expect(comparison.querySelector('.detail__previous-date')?.hasAttribute('hidden')).toBe(true);
        expect(comparison.textContent).toContain('−100 kcal');
    });
    it('switches the reference to previous and distributes shares across water time bands', () => {
        const water = { early: 100, morning: 500, noon: 400, afternoon: 500, evening: 400 };
        const { root } = setup({
            metric: 'water',
            mean: true,
            compare: true,
            selected: statisticsBucketFixture({ parts: Object.values(water), days: 7, tracked: 4 }),
        });
        expect(root.textContent).toContain('4 of 7 days');
        expect(root.textContent).toContain('STATISTICS.PANELS.BY_TIME');
        expect(root.textContent).toContain('100 ml');
        expect(root.querySelector('.detail__comparison')?.textContent).toContain('+150 ml');
        expect([...root.querySelectorAll('.percentage')].reduce((sum, item) => sum + Number.parseInt(item.textContent, 10), 0)).toBe(
            FULL_SHARE,
        );
        expect(root.querySelectorAll('.detail__header button:disabled')).toHaveLength(2);
    });
});

describe('Statistics meal details and loading', () => {
    it('shows three energy shares and a drill-down action instead of meal details for grouped macros', () => {
        const { root, fixture } = setup({ metric: 'macros', mode: 'line', grain: 'week' });
        expect(root.querySelectorAll('.matrix .macros')).toHaveLength(MACRO_COUNT);
        expect(root.querySelector('.matrix')?.textContent).toContain('110 / 125 g');
        expect(root.querySelectorAll('[role="radio"]')).toHaveLength(0);
        const drill = vi.fn();
        fixture.componentInstance.drill.subscribe(drill);
        requiredItem(root.querySelectorAll<HTMLButtonElement>('.detail > fd-ui-button button'), 0).click();
        expect(drill).toHaveBeenCalledOnce();
    });
    it('distinguishes no records and unavailable details from logged zero grams', () => {
        const base = statisticsBucketFixture();
        const { root, fixture } = setup({ metric: 'fiber', selected: { ...base, values: { ...base.values, fiber: null } } });
        expect(root.textContent).toContain('STATISTICS.PANELS.NO_FOOD');
        expect(root.querySelectorAll('.part')).toHaveLength(0);
        fixture.componentRef.setInput(
            'data',
            statisticsReportFixture({
                metric: 'fiber',
                selected: { ...base, values: { ...base.values, fiber: 0 }, parts: [0, 0, 0, 0, 0] },
            }),
        );
        fixture.detectChanges();
        expect(root.querySelector('.part')?.textContent).toContain('0 g');
        fixture.componentRef.setInput('data', statisticsReportFixture({ selected: { ...base, parts: [] } }));
        fixture.detectChanges();
        expect(root.textContent).toContain('STATISTICS.PANELS.NO_DETAILS');
    });
    it('hides interactive controls while loading', () => {
        const { root } = setup({}, true);
        expect(root.querySelectorAll('fd-skeleton')).toHaveLength(PLACEHOLDER_COUNT);
        expect(root.querySelectorAll('button')).toHaveLength(0);
    });
});

it('shows a trace contribution distinctly from an unrecorded macro', () => {
    const day = statisticsBucketFixture();
    const selected = { ...day, values: { ...day.values, fat: null, protein: 1, carbs: 300 } };
    const { root } = setup({ metric: 'macros', selected });
    expect(root.querySelector('.matrix')?.textContent).toContain('<1%');
    expect(root.querySelector('.matrix')?.textContent).toContain('—');
});

it('labels the comparison year when the preceding day is in December', () => {
    const start = new Date('2026-01-01T00:00:00');
    const selected = statisticsBucketFixture({ start, end: start });
    const { root } = setup({ compare: true, selected, overall: selected });
    expect(root.querySelector('.detail__previous-date')?.textContent).toContain('Dec 31, 2025');
});
