import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { statisticsBucketFixture, statisticsReportFixture } from '../../testing/statistics-report.fixture';
import { StatisticsDietStabilityCardComponent } from './statistics-diet-stability-card';

const NUTRIENT_COUNT = 4;
const PLACEHOLDERS_PER_NUTRIENT = 5;

function setup(): { root: HTMLElement; fixture: ComponentFixture<StatisticsDietStabilityCardComponent> } {
    TestBed.configureTestingModule({ imports: [StatisticsDietStabilityCardComponent], providers: [provideTranslateTesting()] });
    const fixture = TestBed.createComponent(StatisticsDietStabilityCardComponent);
    const root = fixture.nativeElement as HTMLElement;
    return { root, fixture };
}

describe('StatisticsDietStabilityCardComponent', () => {
    it('shows four daily nutrient averages even when the selected trend is water', () => {
        const { fixture, root } = setup();
        const base = statisticsBucketFixture();
        const overall = statisticsBucketFixture({ values: { ...base.values, protein: 200 }, goals: { ...base.goals, carbs: null } });
        fixture.componentRef.setInput('data', statisticsReportFixture({ overall, metric: 'water' }));
        fixture.detectChanges();
        expect(root.querySelectorAll('[data-nutrient]')).toHaveLength(NUTRIENT_COUNT);
        expect(root.querySelector('[data-nutrient="fat"]')?.textContent).toContain('STATISTICS.PANELS.UNCHANGED');
        expect(root.querySelector('[data-nutrient="protein"]')?.textContent).toContain('200 / 125');
        expect(root.querySelector('[data-nutrient="protein"] .nutrients__percent')?.textContent).toBe('160%');
        expect(root.querySelector<HTMLElement>('[data-nutrient="protein"] .nutrients__track--over span')?.style.width).toBe('62.5%');
        expect(root.querySelectorAll('.nutrients__track--over')).toHaveLength(1);
        expect(root.querySelector('[data-nutrient="fat"] .nutrients__percent')?.textContent).toBe('100%');
        expect(root.querySelector<HTMLElement>('[data-nutrient="fat"] .nutrients__track span')?.style.width).toBe('100%');
        expect(root.querySelector('[data-nutrient="fiber"] .nutrients__percent')?.textContent).toBe('80%');
        expect(root.querySelector<HTMLElement>('[data-nutrient="fiber"] .nutrients__track span')?.style.width).toBe('80%');
        expect(root.querySelector('[data-nutrient="carbs"]')?.textContent).toContain('230 / —');
        expect(root.querySelectorAll('.nutrients__track--missing')).toHaveLength(1);
    });
    it('distinguishes missing food entries from zero grams', () => {
        const { fixture, root } = setup();
        const base = statisticsBucketFixture();
        const overall = statisticsBucketFixture({ values: { ...base.values, fat: null, fiber: 0 } });
        fixture.componentRef.setInput('data', statisticsReportFixture({ overall, comparisonAvailable: false }));
        fixture.detectChanges();
        expect(root.querySelector('[data-nutrient="fat"]')?.textContent).toContain('— / 60');
        expect(root.querySelector('[data-nutrient="fiber"]')?.textContent).toContain('0 / 25');
        expect(root.querySelector('[data-nutrient="fiber"] .nutrients__percent')?.textContent).toBe('0%');
        expect(root.querySelector('[data-nutrient="fat"] .nutrients__percent')?.textContent).toBe('');
        expect(root.querySelectorAll('.nutrients__delta')).toHaveLength(0);
        expect(root.textContent).not.toContain('STATISTICS.PANELS.NO_COMPARISON');
    });
    it('distinguishes slight overages, shortfalls and small entries from exact thresholds', () => {
        const { fixture, root } = setup();
        const base = statisticsBucketFixture();
        const overall = statisticsBucketFixture({ values: { ...base.values, protein: 125.1, fat: 59.9, carbs: 0.2 } });
        fixture.componentRef.setInput('data', statisticsReportFixture({ overall }));
        fixture.detectChanges();
        expect(root.querySelector('[data-nutrient="protein"] .nutrients__percent')?.textContent).toBe('>100%');
        expect(root.querySelector('[data-nutrient="fat"] .nutrients__percent')?.textContent).toBe('<100%');
        expect(root.querySelector('[data-nutrient="carbs"] .nutrients__percent')?.textContent).toBe('<1%');
    });
    it('keeps gram values visible without deriving a percentage for a zero target', () => {
        const { fixture, root } = setup();
        const base = statisticsBucketFixture();
        const overall = statisticsBucketFixture({ goals: { ...base.goals, fat: 0 } });
        fixture.componentRef.setInput('data', statisticsReportFixture({ overall }));
        fixture.detectChanges();
        const fat = root.querySelector('[data-nutrient="fat"]');
        expect(fat?.textContent).toContain('60 / 0');
        expect(fat?.querySelector('.nutrients__percent')?.textContent).toBe('');
        expect(fat?.querySelector('.nutrients__track--missing')).toBeInstanceOf(HTMLElement);
    });
    it('omits repeated comparison notes for an empty food period even when previous entries exist', () => {
        const { fixture, root } = setup();
        const values = { calories: null, protein: null, fat: null, carbs: null, fiber: null, water: null };
        const overall = statisticsBucketFixture({ values, tracked: 0 });
        fixture.componentRef.setInput('data', statisticsReportFixture({ overall }));
        fixture.detectChanges();
        expect(root.querySelectorAll('[data-nutrient]')).toHaveLength(NUTRIENT_COUNT);
        expect(root.querySelectorAll('.nutrients__delta')).toHaveLength(0);
        expect(root.textContent).toContain('— / 125');
    });
});

describe('StatisticsDietStabilityCardComponent loading', () => {
    it('keeps current amounts visible while comparison placeholders give way to changes', () => {
        const { fixture, root } = setup();
        fixture.componentRef.setInput('data', statisticsReportFixture({ comparisonAvailable: false }));
        fixture.componentRef.setInput('comparisonLoading', true);
        fixture.detectChanges();
        expect(root.querySelector('[data-nutrient="protein"]')?.textContent).toContain('110 / 125');
        expect(root.querySelectorAll('.nutrients__amount fd-skeleton')).toHaveLength(NUTRIENT_COUNT);
        expect(root.querySelectorAll('.nutrients__delta')).toHaveLength(0);

        fixture.componentRef.setInput('data', statisticsReportFixture());
        fixture.componentRef.setInput('comparisonLoading', false);
        fixture.detectChanges();
        expect(root.querySelectorAll('fd-skeleton')).toHaveLength(0);
        expect(root.querySelectorAll('.nutrients__delta')).toHaveLength(NUTRIENT_COUNT);
    });
    it('skips missing amounts, compares zero and clears placeholders when comparison is unavailable', () => {
        const { fixture, root } = setup();
        const { values } = statisticsBucketFixture();
        const overall = statisticsBucketFixture({ values: { ...values, fat: null, fiber: 0 } });
        fixture.componentRef.setInput('data', statisticsReportFixture({ overall, comparisonAvailable: false }));
        fixture.componentRef.setInput('comparisonLoading', true);
        fixture.detectChanges();
        expect(root.querySelector('[data-nutrient="fat"] fd-skeleton')).toBeNull();
        expect(root.querySelector('[data-nutrient="fiber"] fd-skeleton')).toBeInstanceOf(HTMLElement);

        fixture.componentRef.setInput('comparisonLoading', false);
        fixture.detectChanges();
        expect(root.querySelectorAll('fd-skeleton, .nutrients__delta')).toHaveLength(0);
        expect(root.querySelector('[data-nutrient="fiber"]')?.textContent).toContain('0 / 25');
    });
    it('reserves four nutrient slots during first load', () => {
        const { fixture, root } = setup();
        fixture.componentRef.setInput('data', statisticsReportFixture());
        fixture.componentRef.setInput('loading', true);
        fixture.detectChanges();
        const slots = root.querySelectorAll('.nutrients__item');
        expect(root.querySelector('.nutrients__header')?.textContent).toContain('STATISTICS.PANELS.NUTRIENTS');
        expect(slots).toHaveLength(NUTRIENT_COUNT);
        for (const slot of slots) {
            expect(slot.querySelectorAll('fd-skeleton')).toHaveLength(PLACEHOLDERS_PER_NUTRIENT);
        }
    });
});
