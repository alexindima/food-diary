import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../../testing/translate-testing.module';
import { calendarDate } from '../../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../../shared/models/semantics/entity-id';
import type { MealPlanDayViewModel } from '../../../../lib/meal-plan-view.mapper';
import { menuDays } from '../../../../lib/plan-calendar';
import {
    planDayNumberFromStored,
    planDurationDays,
    plannedMealTypeFromStored,
    plannedServingsFromStored,
} from '../../../../models/meal-plan-values';
import { MealPlanDetailDaysComponent } from './meal-plan-detail-days';

describe('MealPlanDetailDaysComponent', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [MealPlanDetailDaysComponent],
            providers: [provideTranslateTesting()],
        });
    });

    it('renders day meals and nutrition items', () => {
        const fixture = createComponent([createDay()]);
        const textContent = getElement(fixture).textContent;

        expect(textContent).toContain('Omelette');
        expect(textContent).toContain('450');
        expect(textContent).toContain('GENERAL.NUTRIENTS.PROTEIN');
        expect(getElement(fixture).querySelector('.comparison:not([hidden])')).toBeNull();
    });

    it('shows the planned and actual calories separately for a different logged portion', () => {
        const day = createDay();
        const meal = requiredItem(day.meals, 0);
        const date = calendarDate('2028-02-29');
        const days = menuDays(
            {
                id: entityId<'meal-plan'>('plan'),
                name: 'Plan',
                dietType: 'Balanced',
                isCurated: false,
                isActive: true,
                startDate: date,
                durationDays: planDurationDays(1),
                days: [day],
            },
            date,
            'en',
            [
                {
                    mealId: entityId<'meal'>('logged'),
                    planMealId: meal.id,
                    recipeId: meal.recipeId,
                    date,
                    servings: 1.5,
                    revision: 'original',
                    caloriesPerServing: 400,
                    proteinsPerServing: null,
                    fatsPerServing: null,
                    carbsPerServing: null,
                },
            ],
        );
        const fixture = createComponent([]);
        fixture.componentRef.setInput('selected', requiredItem(days, 0));
        fixture.detectChanges();
        const values = getElement(fixture).querySelectorAll('.comparison:not([hidden]) .kcal');
        expect(Array.from(values, node => node.textContent.trim())).toEqual(['450 GENERAL.UNITS.KCAL', '600 GENERAL.UNITS.KCAL']);
        expect(getElement(fixture).querySelector('.energy:not([hidden])')).toBeNull();
    });

    it('updates large nutrient values when the language changes', () => {
        const day = createDay();
        requiredItem(requiredItem(day.meals, 0).nutritionItems, 0).value = 1500;
        const fixture = createComponent([day]);
        const element = getElement(fixture);
        const translateService = TestBed.inject(TranslateService);

        translateService.use('ru');
        fixture.detectChanges();
        expect(element.textContent).toContain('1\u00A0500');
        translateService.use('en');
        fixture.detectChanges();
        expect(element.textContent).toContain('1,500');
    });
});

function getElement(fixture: ComponentFixture<MealPlanDetailDaysComponent>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
}

function createComponent(days: MealPlanDayViewModel[]): ComponentFixture<MealPlanDetailDaysComponent> {
    const fixture = TestBed.createComponent(MealPlanDetailDaysComponent);
    fixture.componentRef.setInput('days', days);
    fixture.detectChanges();

    return fixture;
}

function createDay(): MealPlanDayViewModel {
    return {
        id: entityId<'meal-plan-day'>('day-1'),
        dayNumber: planDayNumberFromStored(1),
        meals: [
            {
                id: entityId<'meal-plan-meal'>('meal-1'),
                mealType: plannedMealTypeFromStored('Breakfast'),
                recipeId: entityId<'recipe'>('recipe-1'),
                recipeName: 'Omelette',
                servings: plannedServingsFromStored(1),
                calories: 450,
                mealTypeKey: 'MEAL_PLANS.MEAL_TYPE.BREAKFAST',
                nutritionItems: [
                    { unitKey: 'GENERAL.UNITS.KCAL', value: 450, prefix: '' },
                    { unitKey: 'GENERAL.UNITS.G', value: 30, prefix: 'GENERAL.NUTRIENTS.PROTEIN' },
                ],
            },
        ],
    };
}
