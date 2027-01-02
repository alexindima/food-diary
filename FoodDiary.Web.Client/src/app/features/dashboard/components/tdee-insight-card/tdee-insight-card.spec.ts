import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import type { TdeeInsight, TdeeTracking } from '../../../../shared/models/tdee-insight.data';
import { TdeeInsightCardComponent } from './tdee-insight-card';

const ESTIMATED_TDEE = 2300;
const ADAPTIVE_TDEE = 2450;
const SUGGESTED_TARGET = 2100;
const TARGET = 2000;
const TRACKING: TdeeTracking = {
    endDate: calendarDate('2026-03-01'),
    nutritionDays: [true, false, true],
    weightCounts: [1, 0, 2],
    requiredNutritionDays: 14,
    requiredWeightEntries: 3,
    requiredWeightSpanDays: 14,
};
const INSIGHT: TdeeInsight = {
    estimatedTdee: ESTIMATED_TDEE,
    adaptiveTdee: null,
    bmr: 1700,
    suggestedCalorieTarget: SUGGESTED_TARGET,
    currentCalorieTarget: TARGET,
    weightTrendPerWeek: null,
    confidence: 'none',
    dataDaysUsed: 0,
    goalAdjustmentHint: null,
    tracking: TRACKING,
};
const DETAILS = '.tdee-card__details button';
const GOAL = '.tdee-balance__goal button';
const APPLY = '.tdee-card__calculated-goal button';

async function setupComponentAsync(insight: TdeeInsight | null = INSIGHT): Promise<{
    fixture: ComponentFixture<TdeeInsightCardComponent>;
    host: HTMLElement;
    component: TdeeInsightCardComponent;
    click: (selector: string) => void;
    button: (selector: string) => HTMLButtonElement;
}> {
    await TestBed.resetTestingModule()
        .configureTestingModule({ imports: [TdeeInsightCardComponent], providers: [provideTranslateTesting()] })
        .compileComponents();
    const fixture: ComponentFixture<TdeeInsightCardComponent> = TestBed.createComponent(TdeeInsightCardComponent);
    fixture.componentRef.setInput('insight', insight);
    fixture.componentRef.setInput('isLoading', false);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const button = (selector: string): HTMLButtonElement => {
        const control = host.querySelector(selector);
        if (!(control instanceof HTMLButtonElement)) {
            throw new Error(`Missing button ${selector}`);
        }
        return control;
    };
    const click = (selector: string): void => {
        button(selector).click();
        fixture.detectChanges();
    };
    return { fixture, host, component: fixture.componentInstance, click, button };
}

describe('TdeeInsightCardComponent', () => {
    it('shows a formula estimate and opens the two tracking rows in place even before adaptation', async () => {
        const { host, button, click, fixture } = await setupComponentAsync();
        expect(host.textContent).toContain('TDEE_CARD.FORMULA_DESCRIPTION');
        expect(host.querySelector('.tdee-card__number')?.textContent.trim()).toBe(ESTIMATED_TDEE.toLocaleString('en'));
        expect(host.querySelector('.tdee-card__tracking')).toBeNull();
        click(DETAILS);
        expect(button(DETAILS).getAttribute('aria-expanded')).toBe('true');
        expect(host.querySelectorAll('.tdee-tracking__row button')).toHaveLength(2);
        const recordedDates = TRACKING.nutritionDays.filter(Boolean).length + TRACKING.weightCounts.filter(count => count > 0).length;
        expect(host.querySelectorAll('.tdee-tracking__days .is-recorded')).toHaveLength(recordedDates);
        expect(host.textContent).toContain('TDEE_CARD.MISSING_FOOD');
        click('.tdee-tracking__row button');
        expect(host.textContent).toContain('TDEE_CARD.FOOD_RULE');
        click('.tdee-tracking__row--weight button');
        expect(host.textContent).toContain('TDEE_CARD.WEIGHT_RULE');
        expect(host.textContent).not.toContain('TDEE_CARD.FOOD_RULE');
        button(DETAILS).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();
        expect(button(DETAILS).getAttribute('aria-expanded')).toBe('false');
        expect(button(GOAL)).toBeInstanceOf(HTMLButtonElement);
    });

    it('prefers the diary estimate, compares the formula and closes on a day change', async () => {
        const insight = { ...INSIGHT, adaptiveTdee: ADAPTIVE_TDEE };
        const { host, click, fixture } = await setupComponentAsync(insight);
        expect(host.querySelector('.tdee-card__number')?.textContent.trim()).toBe(ADAPTIVE_TDEE.toLocaleString('en'));
        click(DETAILS);
        expect(host.textContent).toContain('TDEE_CARD.FORMULA_BELOW');
        fixture.componentRef.setInput('insight', { ...insight, tracking: { ...TRACKING, endDate: calendarDate('2026-03-02') } });
        fixture.detectChanges();
        expect(host.querySelector('.tdee-card__tracking')).toBeNull();
    });

    it('previews a comparison without writing and restores the selected day goal on release', async () => {
        const { fixture, host, component } = await setupComponentAsync();
        const apply = vi.fn();
        component.applyGoal.subscribe(apply);
        fixture.componentRef.setInput('dailyGoal', ADAPTIVE_TDEE);
        fixture.detectChanges();
        const slider = host.querySelector('input');
        if (!(slider instanceof HTMLInputElement)) {
            throw new Error('Expected a range input');
        }
        expect(slider.valueAsNumber).toBe(ADAPTIVE_TDEE);
        slider.valueAsNumber = ESTIMATED_TDEE;
        slider.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(host.textContent).toContain('TDEE_CARD.GOAL_EQUAL');
        slider.dispatchEvent(new Event('pointerup'));
        fixture.detectChanges();
        expect(slider.valueAsNumber).toBe(ADAPTIVE_TDEE);
        expect(apply).not.toHaveBeenCalled();
    });
});

describe('TdeeInsightCardComponent goal actions', () => {
    it('keeps current-goal changes explicit on historical dates and locks repeated submissions', async () => {
        const { component, fixture, host, click, button } = await setupComponentAsync();
        const applied = vi.fn();
        component.applyGoal.subscribe(applied);
        fixture.componentRef.setInput('isHistorical', true);
        fixture.detectChanges();
        click(GOAL);
        expect(host.textContent).toContain('TDEE_CARD.CURRENT_ESTIMATE_NOTICE');
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        expect(button(APPLY).disabled).toBe(true);
        expect(host.querySelector('.tdee-card')?.hasAttribute('inert')).toBe(false);
        fixture.componentRef.setInput('isLoading', false);
        fixture.componentRef.setInput('isApplyingGoal', true);
        fixture.detectChanges();
        expect(button(APPLY).disabled).toBe(true);
        click(APPLY);
        expect(applied).not.toHaveBeenCalled();
        fixture.componentRef.setInput('isApplyingGoal', false);
        fixture.detectChanges();
        click(APPLY);
        expect(applied).toHaveBeenCalledExactlyOnceWith(SUGGESTED_TARGET);
        fixture.componentRef.setInput('insight', { ...INSIGHT, currentCalorieTarget: SUGGESTED_TARGET });
        fixture.detectChanges();
        expect(button(GOAL)).toBeInstanceOf(HTMLButtonElement);
    });

    it('retains summary metrics for older responses and never fabricates tracking days', async () => {
        const { host, click } = await setupComponentAsync({ ...INSIGHT, tracking: null, suggestedCalorieTarget: null });
        click(DETAILS);
        expect(host.textContent).toContain('TDEE_CARD.BMR');
        expect(host.querySelector('.tdee-tracking__days')).toBeNull();
        click(DETAILS);
        click(GOAL);
        expect(host.querySelector(APPLY)).toBeNull();
    });

    it('provides setup actions without a goal or estimate, and keeps the setup panel accessible during a refresh', async () => {
        const { component, host, fixture, click } = await setupComponentAsync(null);
        const setup = vi.fn();
        component.profileAction.subscribe(setup);
        component.goalsAction.subscribe(setup);
        click('.tdee-card__empty button');
        fixture.componentRef.setInput('insight', { ...INSIGHT, currentCalorieTarget: null });
        fixture.detectChanges();
        click('fd-tdee-balance button');
        expect(setup).toHaveBeenCalledTimes(2);
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        expect(host.querySelector('.tdee-card[aria-busy="true"]')?.hasAttribute('inert')).toBe(false);
        expect(host.querySelector('fd-tdee-balance')).not.toBeNull();
        expect(host.querySelector('fd-skeleton')).toBeNull();
    });
});

describe('TDEE loading states', () => {
    it('renders the setup placeholder only while waiting for the selected day', async () => {
        const { host, fixture } = await setupComponentAsync();
        fixture.componentRef.setInput('insight', undefined);
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        expect(host.querySelector('.tdee-card__summary fd-skeleton')).not.toBeNull();
        expect(host.querySelector('.tdee-card__number')).toBeNull();
        fixture.componentRef.setInput('expectSetup', true);
        fixture.detectChanges();
        const setup = host.querySelector('.tdee-card__empty');
        expect(setup?.querySelector('fd-skeleton')).toBeInstanceOf(HTMLElement);
        expect(setup?.querySelector('button')).toBeNull();
        fixture.componentRef.setInput('insight', null);
        fixture.componentRef.setInput('isLoading', false);
        fixture.detectChanges();
        expect(host.querySelector('.tdee-card__empty')).toBe(setup);
        expect(setup?.querySelector('fd-skeleton')).toBeNull();
        expect(setup?.querySelector('button')).toBeInstanceOf(HTMLButtonElement);
    });

    it('keeps the active panel during a same-day refresh and resumes it afterwards', async () => {
        const { click, host, fixture } = await setupComponentAsync();
        click(DETAILS);
        const tracking = host.querySelector('fd-tdee-tracking');
        expect(tracking).not.toBeNull();
        for (const busy of [true, false]) {
            fixture.componentRef.setInput('isLoading', busy);
            fixture.detectChanges();
            expect(host.querySelector('fd-tdee-tracking')).toBe(tracking);
            expect(host.querySelector('.tdee-card')?.hasAttribute('inert')).toBe(false);
        }
    });
});

describe('TDEE details and goal panel', () => {
    it.each([
        { expected: 'MISSING_BOTH', requirements: { requiredWeightEntries: 4 } },
        { expected: 'MISSING_WEIGHT', requirements: { requiredNutritionDays: 2, requiredWeightEntries: 4 } },
        { expected: 'SPAN', requirements: { requiredNutritionDays: 2 } },
        { expected: 'ESTIMATE_ONLY', requirements: { requiredNutritionDays: 2, requiredWeightSpanDays: 2 } },
    ])('explains $expected when the expanded rule is collapsed', async ({ expected, requirements }) => {
        const { click, host } = await setupComponentAsync({ ...INSIGHT, tracking: { ...TRACKING, ...requirements } });
        click(DETAILS);
        click('.tdee-tracking__row--weight button');
        expect(host.textContent).toContain('TDEE_CARD.WEIGHT_RULE');
        click('.tdee-tracking__row--weight button');
        expect(host.textContent).toContain(`TDEE_CARD.${expected}`);
    });

    it('restores focus to the goal after escape and leaves subsequent escape for the parent', async () => {
        const { click, fixture, button, host } = await setupComponentAsync();
        click(GOAL);
        host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        fixture.detectChanges();
        expect(document.activeElement).toBe(button(GOAL));
        const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
        const stop = vi.spyOn(escape, 'stopPropagation');
        host.dispatchEvent(escape);
        expect(stop).not.toHaveBeenCalled();
    });

    it('ignores late application events during a save or without a current target', async () => {
        const { component, fixture } = await setupComponentAsync();
        const applied = vi.fn();
        component.applyGoal.subscribe(applied);
        fixture.componentRef.setInput('isApplyingGoal', true);
        component['onApplyGoal']();
        fixture.componentRef.setInput('isApplyingGoal', false);
        fixture.componentRef.setInput('insight', { ...INSIGHT, currentCalorieTarget: null });
        component['onApplyGoal']();
        fixture.componentRef.setInput('insight', null);
        component['onApplyGoal']();
        expect(applied).not.toHaveBeenCalled();
    });
});
