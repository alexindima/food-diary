import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../../testing/translate-testing.module';
import type { DietType } from '../../../../models/meal-plan.data';
import { MealPlanListFiltersComponent } from './meal-plan-list-filters';

describe('MealPlanListFiltersComponent', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [MealPlanListFiltersComponent],
            providers: [provideTranslateTesting(), provideRouter([])],
        });
    });

    it('builds options from selected type', () => {
        const fixture = createComponent('Keto');
        const component = fixture.componentInstance;

        expect(component['options']().find(option => option.value === null)?.fill).toBe('outline');
        expect(component['options']().find(option => option.value === 'Keto')?.fill).toBe('solid');
        expect(component['options']().find(option => option.value === 'Balanced')?.fill).toBe('outline');
    });

    it('emits the selected diet from the filter menu', async () => {
        const fixture = createComponent(null);
        const component = fixture.componentInstance;
        const filterChange = vi.fn();
        component['filterChange'].subscribe(filterChange);

        const host = fixture.nativeElement as HTMLElement;
        const trigger = host.querySelector('button[aria-label="MEAL_PLANS.DIET_FILTER"]');
        if (!(trigger instanceof HTMLButtonElement)) {
            throw new Error('Missing filter button');
        }
        trigger.click();
        fixture.detectChanges();
        await fixture.whenStable();
        const balanced = Array.from(document.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')).find(option =>
            option.textContent.includes('MEAL_PLANS.DIET_TYPE.BALANCED'),
        );
        if (balanced === undefined) {
            throw new Error('Missing diet option');
        }
        balanced.click();
        expect(filterChange).toHaveBeenCalledWith('Balanced');
    });

    it('visibly marks the selected diet and emits changes from each source button', () => {
        const fixture = createComponent('Keto');
        const element: HTMLElement = fixture.debugElement.nativeElement as HTMLElement;
        const active = element.querySelector('.diet-reset button');
        expect(active?.textContent).toContain('MEAL_PLANS.DIET_TYPE.KETO');
        const changed = vi.fn();
        fixture.componentInstance.sourceChange.subscribe(changed);

        for (const key of ['MEAL_PLANS.CATALOG_UI.MINE', 'MEAL_PLANS.CATALOG_UI.CATALOG']) {
            const buttons = Array.from(element.querySelectorAll<HTMLButtonElement>('button[role="radio"]'));
            const button = buttons.find(candidate => candidate.textContent.trim() === key);
            if (button === undefined) {
                throw new Error(`Expected source button ${key}`);
            }
            button.click();
            fixture.detectChanges();
        }
        expect(changed.mock.calls).toEqual([['saved'], ['curated']]);
    });
});

function createComponent(selectedType: DietType | null): ComponentFixture<MealPlanListFiltersComponent> {
    const fixture = TestBed.createComponent(MealPlanListFiltersComponent);
    fixture.componentRef.setInput('selectedType', selectedType);
    fixture.detectChanges();

    return fixture;
}
