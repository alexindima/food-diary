import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { statisticsBucketFixture, statisticsReportFixture } from '../../testing/statistics-report.fixture';
import { StatisticsOverviewCardComponent } from './statistics-overview-card';

const SUMMARY_COUNT = 3;
const PLACEHOLDER_COUNT = 9;

function setup(): { root: HTMLElement; fixture: ComponentFixture<StatisticsOverviewCardComponent> } {
    TestBed.configureTestingModule({ imports: [StatisticsOverviewCardComponent], providers: [provideTranslateTesting()] });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
        GENERAL: { UNITS: { G: 'g', KCAL: 'kcal' } },
        STATISTICS: {
            PANELS: {
                AVERAGE: 'Daily average',
                DAILY: 'Daily {{metric}}',
                COVERAGE: '{{percent}}% coverage',
                TRACKED_DAYS: '{{count}} of {{total}} days logged',
                GOAL_DELTA: '{{delta}} {{unit}} vs goal',
                OF_DAYS: 'of {{total}}',
            },
            TREND: { COMPARE: 'Previous period', METRIC: { CALORIES: 'energy', FAT: 'fat' } },
        },
    });
    translate.use('en');
    const fixture = TestBed.createComponent(StatisticsOverviewCardComponent);
    const root = fixture.nativeElement as HTMLElement;
    return { root, fixture };
}

describe('StatisticsOverviewCardComponent', () => {
    it('uses the overall metric and tracked days even when the chart selection is different', () => {
        const { fixture, root } = setup();
        const base = statisticsBucketFixture();
        const overall = statisticsBucketFixture({
            end: new Date('2026-12-25T23:59:59'),
            days: 4,
            tracked: 3,
            values: { ...base.values, fat: 54 },
            previous: { ...base.previous, fat: 64 },
        });
        fixture.componentRef.setInput('data', statisticsReportFixture({ metric: 'fat', overall, drilled: true }));
        fixture.detectChanges();
        expect(root.textContent).toContain('Daily fat');
        expect(root.textContent).toContain('54 g');
        expect(root.textContent).toContain('60 g');
        expect(root.textContent).toContain('−6 g vs goal');
        expect(root.textContent).toContain('3 of 4 days logged');
        expect(root.textContent).toContain('Previous period');
        expect(root.textContent).toContain('64 g');
        expect(root.textContent).toMatch(/Dec 18\s*–\s*21/u);
    });

    it('describes the plan for all days when no entry was recorded for the selected metric', () => {
        const { fixture, root } = setup();
        const day = statisticsBucketFixture();
        const overall = statisticsBucketFixture({ days: 3, tracked: 0, values: { ...day.values, fat: null } });
        fixture.componentRef.setInput('data', statisticsReportFixture({ metric: 'fat', overall }));
        fixture.detectChanges();
        expect(root.textContent).toContain('60 g');
        expect(root.textContent).toContain('STATISTICS.PANELS.PERIOD_PLAN');
        expect(root.textContent).not.toContain('STATISTICS.PANELS.RECORDED_ONLY');
        expect(root.textContent).toContain('0 of 3');
    });

    it('uses energy for mixed macros and falls back to coverage when comparisons are unavailable', () => {
        const { fixture, root } = setup();
        const overall = statisticsBucketFixture({ days: 4, tracked: 3 });
        fixture.componentRef.setInput('data', statisticsReportFixture({ metric: 'macros', overall, comparisonAvailable: false }));
        fixture.detectChanges();
        expect(root.textContent).toContain('Daily average');
        expect(root.textContent).toContain('−100 kcal vs goal');
        expect(root.textContent).toContain('STATISTICS.PANELS.NO_COMPARISON');
        expect(root.textContent).not.toContain('Previous period');
        expect(root.textContent).toContain('75% coverage');
    });

    it('distinguishes a zero goal and zero previous reading from missing data across a year boundary', () => {
        const { fixture, root } = setup();
        const base = statisticsBucketFixture();
        const overall = statisticsBucketFixture({
            start: new Date('2026-01-01T00:00:00'),
            end: new Date('2026-01-01T23:59:59'),
            goals: { ...base.goals, calories: 0 },
            previous: { ...base.previous, calories: 0 },
        });
        fixture.componentRef.setInput('data', statisticsReportFixture({ overall }));
        fixture.detectChanges();
        expect(root.textContent).toContain('+1,900 kcal vs goal');
        expect(root.textContent).toContain('Dec 31, 2025');
        const missing = statisticsBucketFixture({
            goals: { ...base.goals, calories: null },
            previous: { ...base.previous, calories: null },
        });
        fixture.componentRef.setInput('data', statisticsReportFixture({ overall: missing }));
        fixture.detectChanges();
        expect(root.textContent).toContain('STATISTICS.PANELS.INCOMPLETE_GOAL');
        expect(root.textContent).not.toContain('vs goal');
        expect(root.textContent).not.toContain('Previous period');
    });

    it('displays three skeleton readings instead of stale data', () => {
        const { fixture, root } = setup();
        fixture.componentRef.setInput('data', statisticsReportFixture());
        fixture.componentRef.setInput('loading', true);
        fixture.detectChanges();
        expect(root.querySelectorAll('.overview__item')).toHaveLength(SUMMARY_COUNT);
        expect(root.querySelectorAll('fd-skeleton')).toHaveLength(PLACEHOLDER_COUNT);
        expect(root.textContent).not.toContain('kcal');
    });
});

it('shows an achieved goal and zero coverage for an empty period without a division error', () => {
    const { fixture, root } = setup();
    const day = statisticsBucketFixture();
    const overall = { ...day, goals: { ...day.goals, calories: day.values.calories } };
    fixture.componentRef.setInput('data', statisticsReportFixture({ overall }));
    fixture.detectChanges();
    expect(root.textContent).toContain('NUTRITION_TREND.ON_TARGET');
    fixture.componentRef.setInput(
        'data',
        statisticsReportFixture({ overall: { ...day, days: 0, tracked: 0 }, comparisonAvailable: false }),
    );
    fixture.detectChanges();
    expect(root.textContent).toContain('0% coverage');
    expect(root.textContent).not.toContain('NaN');
});
