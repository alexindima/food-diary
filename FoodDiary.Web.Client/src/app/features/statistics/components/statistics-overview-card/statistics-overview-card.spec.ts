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
            PANELS: { DAILY: 'Daily {{metric}}', CHANGE: '{{delta}} {{unit}}', COVERAGE: '{{percent}}% coverage', OF_DAYS: 'of {{total}}' },
            TREND: { METRIC: { CALORIES: 'energy', FAT: 'fat' } },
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
        const overall = statisticsBucketFixture({ days: 4, tracked: 3, values: { ...base.values, fat: 54 } });
        fixture.componentRef.setInput('data', statisticsReportFixture({ metric: 'fat', overall }));
        fixture.detectChanges();
        expect(root.textContent).toContain('Daily fat');
        expect(root.textContent).toContain('54 g');
        expect(root.textContent).toContain('60 g');
        expect(root.textContent).toContain('−6 g');
        expect(root.textContent).toContain('3 of 4');
        expect(root.textContent).toContain('75% coverage');
        expect(root.textContent).toContain('STATISTICS.PANELS.RECORDED_ONLY');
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

    it('uses energy for mixed macros and never invents a comparison', () => {
        const { fixture, root } = setup();
        fixture.componentRef.setInput('data', statisticsReportFixture({ metric: 'macros', comparisonAvailable: false }));
        fixture.detectChanges();
        expect(root.textContent).toContain('Daily energy');
        expect(root.textContent).toContain('STATISTICS.PANELS.NO_COMPARISON');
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
