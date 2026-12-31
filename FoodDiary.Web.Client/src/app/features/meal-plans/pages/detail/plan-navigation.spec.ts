import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { UserService } from '../../../../shared/api/user.service';
import { MeasurementUnit } from '../../../../shared/models/product.data';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { MealPlanFacade } from '../../lib/meal-plan.facade';
import { type MealPlanDiaryEntry, MealPlanDiaryFacade } from '../../lib/meal-plan-diary.facade';
import { DAYS_IN_WEEK } from '../../lib/plan-calendar';
import { PlanMenuFacade } from '../../lib/plan-menu.facade';
import type { MealPlan, MealPlanDay, MealPlanMeal } from '../../models/meal-plan.data';
import { planDayNumber, planDurationDays, plannedMealTypeFromStored, plannedServings } from '../../models/meal-plan-values';
import { PlanNavigationComponent } from './plan-navigation';
import { PlanTotalsComponent } from './plan-totals';

const meal: MealPlanMeal = {
    id: entityId<'meal-plan-meal'>('meal'),
    recipeId: entityId<'recipe'>('recipe'),
    mealType: plannedMealTypeFromStored('Breakfast'),
    servings: plannedServings(1),
    calories: 420,
    proteins: 30,
    fats: 20,
    carbs: 30,
};
const logged: MealPlanDiaryEntry = {
    mealId: entityId<'meal'>('entry'),
    canRemoveFromPlan: true,
    planMealId: meal.id,
    recipeId: meal.recipeId,
    servings: 1,
    date: calendarDate('2028-02-29'),
    revision: 'original',
    caloriesPerServing: 420,
    proteinsPerServing: 30,
    fatsPerServing: 20,
    carbsPerServing: 30,
};
const secondDay = 2;
const fourMeals: MealPlanDay = {
    id: entityId<'meal-plan-day'>('day'),
    dayNumber: planDayNumber(secondDay),
    meals: ['meal', 'lunch', 'snack', 'dinner'].map(id => ({ ...meal, id: entityId<'meal-plan-meal'>(id) })),
};

function singleMealDay(day: number, calories: number | null): MealPlanDay {
    return {
        id: entityId<'meal-plan-day'>(`day-${day}`),
        dayNumber: planDayNumber(day),
        meals: [{ ...meal, id: day === secondDay ? logged.planMealId : entityId<'meal-plan-meal'>(`meal-${day}`), calories }],
    };
}

const firstWeekCalories = 420;
const firstWeek = Array.from({ length: DAYS_IN_WEEK }, (_, index) => singleMealDay(index + 1, firstWeekCalories));
const nextDay = DAYS_IN_WEEK + 1;
const lastDay = DAYS_IN_WEEK + 2;
const eighthDayCalories = 600;
const ninthDayCalories = 800;
const eighthDay = singleMealDay(nextDay, eighthDayCalories);
const ninthDay = singleMealDay(lastDay, ninthDayCalories);

function render(
    days: number,
    menuDays: MealPlanDay[] = [fourMeals],
): {
    menu: PlanMenuFacade;
    host: HTMLElement;
    list: Mock<MealPlanDiaryFacade['list']>;
    listProducts: Mock<MealPlanDiaryFacade['listProducts']>;
    refreshPlan: () => void;
    updateAsync: () => Promise<void>;
} {
    const plan: MealPlan = {
        id: entityId<'meal-plan'>('personal'),
        isCurated: false,
        isActive: true,
        startDate: '2028-02-28',
        name: 'Menu',
        dietType: 'Balanced',
        durationDays: planDurationDays(days),
        averageCaloriesPerDay: 500,
        days: menuDays,
    };
    const list = vi.fn<MealPlanDiaryFacade['list']>().mockReturnValue(of([logged]));
    const listProducts = vi.fn<MealPlanDiaryFacade['listProducts']>().mockReturnValue(of([]));
    const selectedPlan = signal(plan);
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            PlanMenuFacade,
            { provide: MealPlanFacade, useValue: { selectedPlan } },
            { provide: MealPlanDiaryFacade, useValue: { list, listProducts } },
            { provide: UserService, useValue: { user: signal(null) } },
        ],
    });
    const translations = TestBed.inject(TranslateService);
    translations.setTranslation('ru', {
        MEAL_PLANS: { UI: { PROGRESS: '{{count}} из {{total}}', LOGGED: 'В дневнике {{count}} из {{total}}', AVERAGE: '{{kcal}} ккал' } },
    });
    translations.use('ru');
    const fixture = TestBed.createComponent(PlanNavigationComponent);
    const host = fixture.nativeElement as HTMLElement;
    const menu = TestBed.inject(PlanMenuFacade);
    menu.pick(secondDay);
    menu.view.set('week');
    const updateAsync = async (): Promise<void> => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    return {
        menu,
        host,
        list,
        listProducts,
        updateAsync,
        refreshPlan: (): void => {
            selectedPlan.set({ ...plan });
        },
    };
}

describe('Meal plan product progress', () => {
    it('includes products alongside recipes in both day and week progress', async () => {
        const product = {
            id: entityId<'meal-plan-product'>('milk'),
            productId: entityId<'product'>('milk'),
            mealType: meal.mealType,
            name: 'Milk',
            amount: 125,
            unit: MeasurementUnit.ML,
            calories: 75,
        };
        const { menu, host, listProducts, updateAsync } = render(secondDay, [
            singleMealDay(1, firstWeekCalories),
            { ...singleMealDay(secondDay, firstWeekCalories), products: [product] },
        ]);
        await updateAsync();
        expect(host.querySelector('.name .progress')?.textContent).toContain('1 из 2');
        expect(host.querySelector('.count:not([hidden])')?.textContent).toContain('1 из 3');
        listProducts.mockReturnValue(
            of([
                {
                    planProductId: product.id,
                    productId: product.productId,
                    date: logged.date,
                    mealId: entityId<'meal'>('drink'),
                    canRemoveFromPlan: true,
                    revision: 'original',
                    amount: product.amount,
                    unit: product.unit,
                    baseAmount: 100,
                    caloriesPerBase: 60,
                    proteinsPerBase: null,
                    fatsPerBase: null,
                    carbsPerBase: null,
                },
            ]),
        );
        menu.reloadDiary();
        await updateAsync();
        expect(host.querySelector('.name .progress')).toBeNull();
        expect(host.querySelector('.name fd-ui-icon')?.textContent).toContain('done_all');
        expect(host.querySelector('.count:not([hidden])')?.textContent).toContain('2 из 3');
    });
});

describe('Meal plan overview', () => {
    it('retries a failed diary read without leaving the visible week', async () => {
        const { menu, host, list, updateAsync } = render(nextDay, [...firstWeek, eighthDay]);
        await updateAsync();
        menu.flip(1);
        list.mockReturnValueOnce(throwError(() => new Error('Diary unavailable')));
        menu.reloadDiary();
        await updateAsync();
        const retry = host.querySelector('.diary-retry:not([hidden]) button');
        expect(retry).toBeInstanceOf(HTMLButtonElement);
        expect(host.querySelector('.count:not([hidden])')).toBeNull();
        if (!(retry instanceof HTMLButtonElement)) {
            throw new Error('Missing retry action');
        }
        list.mockClear();
        retry.click();
        await updateAsync();
        expect(list).toHaveBeenCalledOnce();
        expect(menu.view()).toBe('week');
        expect(menu.selected()).toBe(nextDay);
        expect(host.querySelector('.diary-retry:not([hidden])')).toBeNull();
        expect(host.querySelector('.count:not([hidden])')?.textContent).toContain('0 из 1');
    });

    it('keeps the selected day and refreshes the diary after the recipe version changes', async () => {
        const { menu, list, refreshPlan, updateAsync } = render(DAYS_IN_WEEK);
        await updateAsync();
        menu.pick(secondDay);
        refreshPlan();
        await updateAsync();
        expect(menu.selected()).toBe(secondDay);
        expect(list).toHaveBeenCalledTimes(2);
    });

    it('distinguishes a partially logged day from a completed day and preserves selection when reloading', async () => {
        const { menu, host, list, updateAsync } = render(DAYS_IN_WEEK);
        await updateAsync();
        expect(host.textContent).toContain('MEAL_PLANS.UI.WEEK');
        expect(host.querySelector('h3')?.textContent).toContain('MEAL_PLANS.UI.MENU');
        expect(host.querySelector('.name .progress')?.textContent).toContain('1 из 4');
        expect(host.querySelector('.name fd-ui-icon')).toBeNull();
        const day = requiredItem(menu.days(), 1);
        list.mockReturnValue(of(day.meals.map(item => ({ ...logged, planMealId: item.id, revision: 'new', servings: 2 }))));
        menu.reloadDiary();
        await updateAsync();
        expect(menu.day()?.date).toBe(logged.date);
        expect(menu.day()?.meals[0]?.entry?.revision).toBe('new');
        expect(menu.view()).toBe('week');
        expect(host.querySelector('.name .progress')).toBeNull();
        expect(host.querySelectorAll('.name fd-ui-icon')).toHaveLength(1);
        expect(host.querySelector('.name fd-ui-icon')?.textContent).toContain('done_all');
    });

    it('shows all days for short plans and explains why incomplete days cannot have totals', async () => {
        const { menu, host, updateAsync } = render(secondDay, [
            singleMealDay(1, firstWeekCalories),
            { ...fourMeals, hasUnavailableMeals: true },
        ]);
        await updateAsync();
        expect(host.textContent).toContain('MEAL_PLANS.UI.ALL_DAYS');
        expect(host.querySelector('h3')?.textContent).toContain('MEAL_PLANS.UI.PLAN_MENU');
        expect(host.querySelector('.name .incomplete:not([hidden])')?.textContent).toContain('MEAL_PLANS.UI.INCOMPLETE');
        expect(host.querySelector('.name .progress')).toBeNull();
        expect(host.querySelector('.count:not([hidden])')).toBeNull();
        const day = requiredItem(menu.days(), 1);
        expect(day.calories).toBeNull();
        const totals = TestBed.createComponent(PlanTotalsComponent);
        totals.componentRef.setInput('day', day);
        totals.detectChanges();
        const panel = totals.nativeElement as HTMLElement;
        expect(panel.textContent).toContain('MEAL_PLANS.UI.INCOMPLETE_TOTALS');
        expect(panel.querySelector('.bar, .macros .pair')).toBeNull();
    });
});

describe('Meal plan weekly summary', () => {
    const average = '.summary .fd-ui-caption:not([hidden])';
    const progress = '.count:not([hidden])';

    it('uses only the visible days for the first week and short last week in both directions', async () => {
        const { menu, host, updateAsync } = render(lastDay, [...firstWeek, eighthDay, ninthDay]);
        await updateAsync();
        expect(host.querySelector(average)?.textContent).toContain('420 ккал');
        expect(host.querySelector(progress)?.textContent).toContain('В дневнике 1 из 7');
        menu.flip(1);
        await updateAsync();
        expect(host.querySelector(average)?.textContent).toContain('700 ккал');
        expect(host.querySelector(progress)?.textContent).toContain('В дневнике 0 из 2');
        menu.flip(-1);
        await updateAsync();
        expect(host.querySelector(average)?.textContent).toContain('420 ккал');
        expect(host.querySelector(progress)?.textContent).toContain('В дневнике 1 из 7');
    });

    it.each([
        { reason: 'missing day', finalDays: [] },
        { reason: 'hidden meal', finalDays: [{ ...ninthDay, hasUnavailableMeals: true }] },
    ])('suppresses both totals only in the week with a $reason', async ({ finalDays }) => {
        const { menu, host, updateAsync } = render(lastDay, [...firstWeek, eighthDay, ...finalDays]);
        await updateAsync();
        expect(host.querySelector(average)?.textContent).toContain('420 ккал');
        expect(host.querySelector(progress)?.textContent).toContain('В дневнике 1 из 7');
        menu.flip(1);
        await updateAsync();
        expect(host.querySelector(average)).toBeNull();
        expect(host.querySelector(progress)).toBeNull();
    });

    it('keeps progress when only calories are unknown', async () => {
        const { menu, host, updateAsync } = render(nextDay, [...firstWeek, singleMealDay(nextDay, null)]);
        menu.flip(1);
        await updateAsync();
        expect(host.querySelector(average)).toBeNull();
        expect(host.querySelector(progress)?.textContent).toContain('В дневнике 0 из 1');
    });
});
