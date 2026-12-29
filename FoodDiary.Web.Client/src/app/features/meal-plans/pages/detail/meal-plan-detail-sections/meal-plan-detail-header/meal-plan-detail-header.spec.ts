import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../../testing/translate-testing.module';
import type { MealPlanDetailHeaderViewModel } from '../../../../lib/meal-plan-view.mapper';
import { MealPlanDetailHeaderComponent } from './meal-plan-detail-header';

describe('MealPlanDetailHeaderComponent', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [MealPlanDetailHeaderComponent],
            providers: [provideTranslateTesting()],
        });
    });

    it('renders adopt action only for curated plans', () => {
        const curatedFixture = createComponent({ isCurated: true });
        const customFixture = createComponent({ isCurated: false });

        expect(getElement(curatedFixture).textContent).toContain('MEAL_PLANS.ADOPT');
        expect(getElement(customFixture).textContent).not.toContain('MEAL_PLANS.ADOPT');
        expect(getElement(curatedFixture).textContent).toContain('MEAL_PLANS.UI.START');
        expect(getElement(customFixture).textContent).toContain('MEAL_PLANS.UI.START');
        expect(getElement(curatedFixture).textContent).not.toContain('MEAL_PLANS.DELETE_PLAN');
        expect(getElement(customFixture).textContent).toContain('MEAL_PLANS.DELETE_PLAN');
    });

    it('emits header actions', () => {
        const fixture = createComponent({ isCurated: true });
        const adoptPlan = vi.fn();
        const schedule = vi.fn();
        fixture.componentInstance['editDates'].subscribe(schedule);
        const generateShoppingList = vi.fn();
        fixture.componentInstance['adoptPlan'].subscribe(adoptPlan);
        fixture.componentInstance['generateShoppingList'].subscribe(generateShoppingList);
        const buttons = getElement(fixture).querySelectorAll<HTMLElement>('fd-ui-button');

        requiredItem(buttons, 0).click();
        requiredItem(buttons, 1).click();
        requiredItem(buttons, 2).click();

        expect(schedule).toHaveBeenCalledOnce();
        expect(adoptPlan).toHaveBeenCalled();
        expect(generateShoppingList).toHaveBeenCalled();
    });

    it('shows removal progress and disables the native actions while deleting', () => {
        const fixture = createComponent({ isCurated: false });
        const deleted = vi.fn();
        fixture.componentInstance.deletePlan.subscribe(deleted);
        fixture.componentRef.setInput('pendingAction', 'delete');
        fixture.detectChanges();
        const buttons = Array.from(getElement(fixture).querySelectorAll<HTMLButtonElement>('button'));
        const remove = buttons.find(button => button.textContent.includes('MEAL_PLANS.DELETE_PLAN'));
        expect(buttons.every(button => button.disabled)).toBe(true);
        expect(remove?.getAttribute('aria-busy')).toBe('true');
        remove?.click();
        expect(deleted).not.toHaveBeenCalled();
    });
});

function createComponent(overrides: Partial<MealPlanDetailHeaderViewModel> = {}): ComponentFixture<MealPlanDetailHeaderComponent> {
    const fixture = TestBed.createComponent(MealPlanDetailHeaderComponent);
    fixture.componentRef.setInput('plan', {
        dietTypeKey: 'MEAL_PLANS.DIET_TYPE.KETO',
        name: 'Keto plan',
        description: null,
        isCurated: true,
        ...overrides,
    });
    fixture.detectChanges();

    return fixture;
}

function getElement(fixture: ComponentFixture<MealPlanDetailHeaderComponent>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
}
