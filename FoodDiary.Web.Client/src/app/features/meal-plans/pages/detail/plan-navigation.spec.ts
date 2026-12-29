import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { UserService } from '../../../../shared/api/user.service';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { MealPlanFacade } from '../../lib/meal-plan.facade';
import { type MealPlanDiaryEntry, MealPlanDiaryFacade } from '../../lib/meal-plan-diary.facade';
import { DAYS_IN_WEEK } from '../../lib/plan-calendar';
import { PlanMenuFacade } from '../../lib/plan-menu.facade';
import type { MealPlan, MealPlanMeal } from '../../models/meal-plan.data';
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

function render(
    days: number,
    hasUnavailableMeals = false,
): {
    menu: PlanMenuFacade;
    host: HTMLElement;
    list: Mock<MealPlanDiaryFacade['list']>;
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
        days: [
            {
                id: entityId<'meal-plan-day'>('day'),
                dayNumber: planDayNumber(secondDay),
                hasUnavailableMeals,
                meals: ['meal', 'lunch', 'snack', 'dinner'].map(id => ({ ...meal, id: entityId<'meal-plan-meal'>(id) })),
            },
        ],
    };
    const list = vi.fn<MealPlanDiaryFacade['list']>().mockReturnValue(of([logged]));
    const selectedPlan = signal(plan);
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            PlanMenuFacade,
            { provide: MealPlanFacade, useValue: { selectedPlan } },
            { provide: MealPlanDiaryFacade, useValue: { list } },
            { provide: UserService, useValue: { user: signal(null) } },
        ],
    });
    const translations = TestBed.inject(TranslateService);
    translations.setTranslation('ru', { MEAL_PLANS: { UI: { PROGRESS: '{{count}} из {{total}}' } } });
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
        updateAsync,
        refreshPlan: (): void => {
            selectedPlan.set({ ...plan });
        },
    };
}

describe('Meal plan overview', () => {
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
        const { menu, host, updateAsync } = render(secondDay, true);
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
