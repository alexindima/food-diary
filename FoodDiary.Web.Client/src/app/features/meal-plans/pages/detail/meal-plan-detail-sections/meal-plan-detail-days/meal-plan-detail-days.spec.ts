import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { assert, beforeEach, describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../../testing/translate-testing.module';
import { MeasurementUnit } from '../../../../../../shared/models/product.data';
import { type CalendarDate, calendarDate } from '../../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../../shared/models/semantics/entity-id';
import type { MealPlanProductDiaryEntry } from '../../../../lib/meal-plan-diary.facade';
import type { MealPlanDayViewModel } from '../../../../lib/meal-plan-view.mapper';
import { menuDays } from '../../../../lib/plan-calendar';
import type { MealPlan, MealPlanProduct } from '../../../../models/meal-plan.data';
import {
    planDayNumberFromStored,
    planDurationDays,
    plannedMealTypeFromStored,
    plannedServingsFromStored,
} from '../../../../models/meal-plan-values';
import { MealPlanDetailDaysComponent } from './meal-plan-detail-days';

beforeEach(() => {
    TestBed.configureTestingModule({
        imports: [MealPlanDetailDaysComponent],
        providers: [provideTranslateTesting()],
    });
});

function productDay(): { product: MealPlanProduct; plan: MealPlan; entry: MealPlanProductDiaryEntry; date: CalendarDate } {
    const product = {
        id: entityId<'meal-plan-product'>('plan-product'),
        productId: entityId<'product'>('milk'),
        mealType: plannedMealTypeFromStored('Snack'),
        name: 'Milk',
        amount: 125.5,
        unit: MeasurementUnit.ML,
        calories: 75,
    };
    const date = calendarDate('2028-02-29');
    const entry: MealPlanProductDiaryEntry = {
        planProductId: product.id,
        productId: product.productId,
        date,
        mealId: entityId<'meal'>('logged'),
        canRemoveFromPlan: true,
        revision: 'original',
        amount: 250,
        unit: MeasurementUnit.G,
        baseAmount: 50,
        caloriesPerBase: 32,
        proteinsPerBase: null,
        fatsPerBase: null,
        carbsPerBase: null,
    };
    const plan: MealPlan = {
        id: entityId<'meal-plan'>('plan'),
        name: 'Plan',
        dietType: 'Balanced',
        isCurated: false,
        isActive: true,
        startDate: date,
        durationDays: planDurationDays(1),
        days: [{ ...createDay(), meals: [], products: [product] }],
    };

    return { product, plan, entry, date };
}

describe('MealPlanDetailDaysComponent product comparisons', () => {
    it.each(['matching', 'amount', 'unit'])('compares %s portions even if calories are unavailable', difference => {
        const { product, plan, entry, date } = productDay();
        const scheduled = { ...plan, days: plan.days.map(day => ({ ...day, products: [{ ...product, calories: null }] })) };
        const logged = {
            ...entry,
            caloriesPerBase: null,
            amount: difference === 'amount' ? entry.amount : product.amount,
            unit: difference === 'unit' ? entry.unit : product.unit,
        };
        const fixture = createComponent([]);
        fixture.componentRef.setInput('selected', requiredItem(menuDays(scheduled, date, 'en', [logged]), 0));
        fixture.detectChanges();
        const comparison = getElement(fixture).querySelector('.comparison:not([hidden])');
        expect(comparison !== null).toBe(difference !== 'matching');
    });
});

describe('MealPlanDetailDaysComponent products', () => {
    it('offers a product draft action with the original quantity on a day without a recipe', () => {
        const { product } = productDay();
        const fixture = createComponent([{ ...createDay(), meals: [], products: [product] }]);
        const added: string[] = [];
        fixture.componentInstance.addProduct.subscribe(item => added.push(item.productId));
        const row = getElement(fixture).querySelector('.meal-plan-meal');
        expect(row?.textContent).toContain('Milk');
        expect(row?.textContent).toContain('125.5 GENERAL.UNITS.ML');
        const button = row?.querySelector('button');
        assert.instanceOf(button, HTMLButtonElement);
        button.click();
        expect(added).toEqual([product.productId]);
        fixture.componentRef.setInput('hasMealDraft', true);
        fixture.detectChanges();
        button.click();
        expect(added).toEqual([product.productId]);
    });

    it('opens a scheduled product directly, even with an unrelated draft, only when the diary is ready', () => {
        const { plan, date } = productDay();
        const fixture = createComponent([]);
        fixture.componentRef.setInput('selected', requiredItem(menuDays(plan, date, 'en', []), 0));
        fixture.componentRef.setInput('hasMealDraft', true);
        fixture.detectChanges();
        const entries: Array<MealPlanProductDiaryEntry | null> = [];
        fixture.componentInstance.openProduct.subscribe(item => entries.push(item.entry));
        const host = getElement(fixture);
        const button = host.querySelector('.meal-plan-meal fd-ui-button button');
        assert.instanceOf(button, HTMLButtonElement);
        expect(button.getAttribute('aria-label')).toBe('MEAL_PLANS.ADD_TO_DIARY Milk');
        button.click();
        expect(entries).toEqual([null]);
        for (const input of ['blocked', 'error']) {
            fixture.componentRef.setInput(input, true);
            fixture.detectChanges();
            expect(host.querySelector('.progress:not([hidden])')).toBeNull();
            button.click();
            fixture.componentRef.setInput(input, false);
        }
        expect(entries).toEqual([null]);
    });

    it('marks the whole product-only day done and shows the original diary quantity, unit and calories separately', () => {
        const { plan, date, entry } = productDay();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', {
            MEAL_PLANS: { UI: { LOGGED: '{{count}} of {{total}}', ACTUAL_AMOUNT: 'Logged · {{amount}} {{unit}}' } },
        });
        translate.use('en');
        const fixture = createComponent([]);
        fixture.componentRef.setInput('selected', requiredItem(menuDays(plan, date, 'en', [entry]), 0));
        fixture.detectChanges();
        const host = getElement(fixture);
        const button = host.querySelector('.done button');
        assert.instanceOf(button, HTMLButtonElement);
        expect(button.getAttribute('aria-label')).toBe('MEAL_PLANS.UI.EDIT_ENTRY Milk');
        expect(host.querySelector('.progress:not([hidden])')?.textContent).toContain('1 of 1');
        expect(host.querySelector('.progress fd-ui-icon:not([hidden])')).not.toBeNull();
        const comparison = host.querySelector('.comparison:not([hidden])');
        expect(comparison?.textContent).toContain('125.5 GENERAL.UNITS.ML');
        expect(comparison?.textContent).toContain('Logged · 250 GENERAL.UNITS.G');
        expect(comparison?.querySelector('.kcal')?.textContent).toContain('75 GENERAL.UNITS.KCAL');
        expect(comparison?.querySelector('.logged.kcal')?.textContent).toContain('160 GENERAL.UNITS.KCAL');
        const entries: Array<MealPlanProductDiaryEntry | null> = [];
        fixture.componentInstance.openProduct.subscribe(item => entries.push(item.entry));
        button.click();
        expect(entries).toEqual([entry]);
    });
});

describe('MealPlanDetailDaysComponent recipes', () => {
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
                    canRemoveFromPlan: true,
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
