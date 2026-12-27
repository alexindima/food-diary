import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { assert, describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { CycleNutritionSummary } from '../../../../shared/models/cycle.data';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { buildCycleNutritionSummaryView } from '../cycle-tracking-page-lib/cycle-tracking-page.mapper';
import { CycleNutritionSummaryCardComponent } from './cycle-nutrition-summary-card';

const requiredCycles = 3;
const dayCount = '.cycle-tracking__nutrition-metric strong';
const empty: CycleNutritionSummary = {
    dateFrom: calendarDate('2026-08-01'),
    dateTo: calendarDate('2026-12-26'),
    loggedCycleDays: 0,
    daysWithMeals: 0,
    bleedingDays: 0,
    averageCaloriesOnBleedingDays: 0,
    averageCaloriesOnNonBleedingCycleDays: 0,
    averageFiberOnBleedingDays: 0,
    averageFiberOnNonBleedingCycleDays: 0,
    averagePainImpactOnDaysWithMeals: 0,
    hasEnoughNutritionData: false,
};
const ready: CycleNutritionSummary = {
    ...empty,
    completedCyclesAnalyzed: 4,
    comparableCycles: requiredCycles,
    loggedCycleDays: 31,
    daysWithMeals: 26,
    bleedingDays: 16,
    averageCaloriesOnBleedingDays: 2135,
    averageCaloriesOnNonBleedingCycleDays: 1850,
    averageFiberOnBleedingDays: 18.5,
    averageFiberOnNonBleedingCycleDays: 24.7,
    averagePainImpactOnDaysWithMeals: 3.5,
    hasEnoughNutritionData: true,
};

function render(summary: CycleNutritionSummary): HTMLElement {
    TestBed.configureTestingModule({
        imports: [CycleNutritionSummaryCardComponent],
        providers: [provideTranslateTesting(), provideRouter([])],
    });
    const fixture = TestBed.createComponent(CycleNutritionSummaryCardComponent);
    fixture.componentRef.setInput('isLoading', false);
    fixture.componentRef.setInput('summary', buildCycleNutritionSummaryView(summary, 'en-US'));
    fixture.detectChanges();
    const root: unknown = fixture.nativeElement;
    assert.instanceOf(root, HTMLElement);
    return root;
}

describe('CycleNutritionSummaryCardComponent', () => {
    it('shows the comparison goal without empty statistics when there are no entries', () => {
        const root = render(empty);
        expect(root.querySelectorAll('.cycle-progress span')).toHaveLength(requiredCycles);
        expect(root.querySelector('a')).toBeNull();
        expect(root.querySelector('.cycle-progress span.is-filled')).toBeNull();
        expect(root.querySelector(dayCount)).toBeNull();
        expect(root.querySelector('table')).toBeNull();
    });

    it('counts only comparable cycles toward the goal and withholds averages until ready', () => {
        const root = render({ ...ready, comparableCycles: 1, hasEnoughNutritionData: false });
        expect(root.querySelectorAll('.cycle-progress span')).toHaveLength(requiredCycles);
        expect(root.querySelectorAll('.cycle-progress span.is-filled')).toHaveLength(1);
        expect(root.querySelector('a')).toBeNull();
        expect(root.querySelector(dayCount)?.textContent).toContain('31');
        expect(root.querySelector('table')).toBeNull();
        expect(root.textContent).not.toContain('2,135');
    });

    it('compares daily calories and fiber for both groups when sufficient data is available', () => {
        const root = render({ ...ready, consentRequired: false });
        expect(root.querySelector('a')).toBeNull();
        const table = root.querySelector('table');
        assert.instanceOf(table, HTMLTableElement);
        expect(table.textContent).toContain('2,135');
        expect(table.textContent).toContain('1,850');
        expect(table.textContent).toContain('18.5');
        expect(table.textContent).toContain('24.7');
    });

    it('hides even a populated summary when consent is required', () => {
        const root = render({ ...ready, consentRequired: true });
        expect(root.textContent).toContain('CYCLE_TRACKING.NUTRITION_CONSENT_REQUIRED');
        expect(root.querySelector('a')?.getAttribute('href')).toBe('/privacy-settings?section=cycle');
        expect(root.querySelector('table')).toBeNull();
        expect(root.querySelector('.cycle-progress')).toBeNull();
        expect(root.querySelector(dayCount)).toBeNull();
    });
});
