import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { createDayCalories } from '../../lib/goals-state.mapper';
import type { GoalsDraft, GoalsMacroDraft } from './goals-editor.models';
import { GoalsNutritionCardComponent } from './goals-nutrition-card';

const BASE_CALORIES = 2000;
const DAY_CALORIES = 2358;
const FIBER_GRAMS = 13;
const MACROS: GoalsMacroDraft[] = [
    { key: 'protein', labelKey: 'Protein', value: 220, percent: 37.32, unit: 'g', accent: 'teal', icon: 'fitness_center' },
    { key: 'fats', labelKey: 'Fat', value: 75, percent: 28.63, unit: 'g', accent: 'orange', icon: 'water_drop' },
    { key: 'carbs', labelKey: 'Carbs', value: 113, percent: 19.17, unit: 'g', accent: 'blue', icon: 'grass' },
    { key: 'fiber', labelKey: 'Fiber', value: FIBER_GRAMS, percent: 0, unit: 'g', accent: 'pink', icon: 'spa' },
];

let fixture: ComponentFixture<GoalsNutritionCardComponent>;
let host: HTMLElement;

beforeEach(() => {
    TestBed.configureTestingModule({ imports: [GoalsNutritionCardComponent], providers: [provideTranslateTesting({ lang: 'en' })] });
    fixture = TestBed.createComponent(GoalsNutritionCardComponent);
    fixture.componentRef.setInput('draft', {
        calories: BASE_CALORIES,
        macros: { protein: 220, fats: 75, carbs: 113, fiber: FIBER_GRAMS },
        water: 0,
        bodyTargets: { weight: 0, waist: 0 },
        invalidBodyTargets: { weight: false, waist: false },
        incompleteNumbers: new Set(),
        cyclingEnabled: true,
        scaleMacros: false,
        preset: 'custom',
        weekUnconfigured: false,
        dayCalories: createDayCalories(DAY_CALORIES),
    } satisfies GoalsDraft);
    fixture.componentRef.setInput('selectedDayName', 'Sunday');
    fixture.componentRef.setInput('calories', DAY_CALORIES);
    fixture.componentRef.setInput('macros', MACROS);
    fixture.componentRef.setInput('incompleteNumbers', new Set());
    fixture.componentRef.setInput('percentMode', false);

    fixture.componentRef.setInput('presetOptions', [{ value: 'custom', label: 'Custom' }]);
    fixture.detectChanges();
    host = fixture.nativeElement as HTMLElement;
});

it('normalizes the same daily target as the weekly stepper while allowing a decimal base', () => {
    const field = requiredItem(host.querySelectorAll<HTMLInputElement>('#goals-editor-calories'), 0);
    const changes: Array<number | null> = [];
    fixture.componentInstance.caloriesChange.subscribe(value => changes.push(value));
    const entered = '2358.4';
    field.value = entered;
    field.dispatchEvent(new Event('input'));
    expect(field.value).toBe(String(DAY_CALORIES));
    field.value = '-1';
    field.dispatchEvent(new Event('input'));
    expect(field.value).toBe('-1');
    fixture.componentRef.setInput('selectedDayName', null);
    fixture.detectChanges();
    field.value = entered;
    field.dispatchEvent(new Event('input'));
    expect(field.value).toBe(entered);
    expect(changes).toEqual([DAY_CALORIES, null, Number(entered)]);
});

it('protects shared gram targets from applying a percentage preset on a zero-calorie day', () => {
    fixture.componentRef.setInput('calories', 0);
    fixture.detectChanges();
    expect(requiredItem(host.querySelectorAll<HTMLButtonElement>('fd-ui-select button'), 0).disabled).toBe(true);
    expect(requiredItem(host.querySelectorAll<HTMLInputElement>('#goals-editor-protein'), 0).disabled).toBe(false);
});

describe('GoalsNutritionCardComponent weekly plan', () => {
    it('shows day ratios and a shortcut back from the base editor', () => {
        fixture.componentRef.setInput('draft', { ...fixture.componentInstance.draft(), scaleMacros: true });
        fixture.detectChanges();
        const base = requiredItem(host.querySelectorAll<HTMLButtonElement>('.balance fd-ui-button button'), 0);
        const clicks: boolean[] = [];
        fixture.componentInstance.toggleBase.subscribe(() => clicks.push(true));
        expect(host.querySelector('.energy label')?.textContent).toContain('Sunday');
        expect(host.querySelector('.balance__status')?.getAttribute('data-state')).toBe('remaining');
        expect(base.textContent).toContain('GOALS_PAGE.BALANCE.EDIT_RATIOS');
        base.click();
        fixture.componentRef.setInput('selectedDayName', null);
        fixture.componentRef.setInput('calories', BASE_CALORIES);
        fixture.detectChanges();
        expect(host.querySelector('.energy label')?.textContent).toContain('GOALS_PAGE.BALANCE.BASE');
        expect(host.querySelector('.balance__status')?.getAttribute('data-state')).toBe('over');
        expect(base.textContent).toContain('GOALS_PAGE.BALANCE.RETURN_TO_PLAN');
        base.click();
        expect(clicks).toEqual([true, true]);
    });

    it('makes only derived values read-only, including when viewing percentages', () => {
        expect(host.querySelector('button[role=switch]')).toBeNull();
        const preset = requiredItem(host.querySelectorAll<HTMLButtonElement>('fd-ui-select button'), 0);
        const protein = requiredItem(host.querySelectorAll<HTMLInputElement>('#goals-editor-protein'), 0);
        const fiber = requiredItem(host.querySelectorAll<HTMLInputElement>('#goals-editor-fiber'), 0);
        fixture.componentRef.setInput('draft', { ...fixture.componentInstance.draft(), scaleMacros: true });
        fixture.detectChanges();
        expect(protein.disabled).toBe(true);
        expect(preset.disabled).toBe(true);
        expect(fiber.disabled).toBe(false);
        expect(host.querySelectorAll('fd-goals-macro-control button')).toHaveLength(2);
        expect(host.querySelector('.balance')?.textContent).toContain('GOALS_PAGE.BALANCE.EDIT_RATIOS');
        fixture.componentRef.setInput('percentMode', true);
        fixture.detectChanges();
        expect(protein.disabled).toBe(true);
        expect(protein.valueAsNumber).toBe(requiredItem(MACROS, 0).percent);
        expect(fiber.valueAsNumber).toBe(FIBER_GRAMS);
        fixture.componentRef.setInput('selectedDayName', null);
        fixture.detectChanges();
        expect(protein.disabled).toBe(false);
        expect(preset.disabled).toBe(false);
    });

    it('removes weekly controls and restores base editing with the plan disabled', () => {
        fixture.componentRef.setInput('selectedDayName', null);
        fixture.componentRef.setInput('draft', { ...fixture.componentInstance.draft(), cyclingEnabled: false, scaleMacros: true });
        fixture.detectChanges();
        expect(host.querySelector('.week-link')).toBeNull();
        expect(host.querySelector('.energy label')?.textContent).toContain('GOALS_PAGE.DAILY_TARGET');
        expect(host.querySelector<HTMLInputElement>('#goals-editor-protein')?.disabled).toBe(false);
    });
});
