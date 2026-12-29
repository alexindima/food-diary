import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { defer, EMPTY, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { UserService } from '../../../shared/api/user.service';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { NUTRITION_GOAL_LOOKUP } from '../../goals/contracts/nutrition-goal-lookup';
import { RECIPE_LOOKUP } from '../../recipes/contracts/recipe-lookup';
import { MealPlanService } from '../api/meal-plan.service';
import type { MealPlan } from '../models/meal-plan.data';
import { planDayNumber, planDurationDays, plannedMealTypeFromStored, plannedServings } from '../models/meal-plan-values';
import { DAYS_IN_WEEK } from './plan-calendar';
import { RecipePlanFacade } from './recipe-plan.facade';

const recipeId = entityId<'recipe'>('soup');
const servingRevision = 'recipe-v1';
const recipe = {
    id: recipeId,
    name: 'Soup',
    isNutritionAutoCalculated: true,
    servings: 2,
    totalCalories: 640,
    totalProteins: 12.5,
    servingRevision,
    steps: [],
};
const goals = { calorieCyclingEnabled: true, mondayCalories: 2200, tuesdayCalories: 2100, dailyCalorieTarget: 2000 };
const breakfast = {
    id: entityId<'meal-plan-meal'>('breakfast'),
    recipeId: entityId<'recipe'>('oats'),
    recipeName: 'Oats',
    mealType: plannedMealTypeFromStored('Breakfast'),
    servings: plannedServings(1),
    calories: 400,
};
const lunch = { ...breakfast, id: entityId<'meal-plan-meal'>('lunch'), mealType: plannedMealTypeFromStored('Lunch'), calories: 550 };
const tuesday = { id: entityId<'meal-plan-day'>('tue'), dayNumber: planDayNumber(2), meals: [breakfast, lunch] };
const plan: MealPlan = {
    id: entityId<'meal-plan'>('personal'),
    name: 'My week',
    dietType: 'Balanced',
    isCurated: false,
    revision: 'menu-v1',
    durationDays: planDurationDays(DAYS_IN_WEEK),
    startDate: '2027-01-04',
    days: [tuesday],
};
const preview = {
    plan: { days: [{ meals: [{ recipeId, recipeServingRevision: servingRevision }] }] },
    revision: 'approved-preview',
};

async function settleAsync(): Promise<void> {
    TestBed.tick();
    await TestBed.inject(ApplicationRef).whenStable();
}

class TestPlanApi {
    public plans: MealPlan[] = [];
    public readonly getPage = vi.fn(() => of({ page: 1, totalPages: 1, data: this.plans }));
    public readonly getById = vi.fn((id: string) => of(this.plans.find(item => item.id === id)));
    public readonly addRecipe = vi.fn(() => of(plan));
    public readonly previewPersonal = vi.fn(() => of(preview));
    public readonly createPersonal = vi.fn(() => of(plan));
}

async function setupAsync(plans: MealPlan[] = [plan]): Promise<{
    vm: RecipePlanFacade;
    api: TestPlanApi;
    close: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
}> {
    const close = vi.fn();
    const error = vi.fn();
    const api = new TestPlanApi();
    api.plans = plans;
    TestBed.configureTestingModule({
        providers: [
            RecipePlanFacade,
            provideRouter([]),
            provideTranslateTesting(),
            { provide: UserService, useValue: { user: signal({}) } },
            { provide: FD_UI_DIALOG_DATA, useValue: { recipeId } },
            { provide: FdUiDialogRef, useValue: { close, acquireDismissalLock: vi.fn(() => vi.fn()) } },
            { provide: FdUiToastService, useValue: { error, success: vi.fn(() => ({ onAction: vi.fn(() => EMPTY) })) } },
            { provide: MealPlanService, useValue: api },
            { provide: NUTRITION_GOAL_LOOKUP, useValue: vi.fn(() => of(goals)) },
            { provide: RECIPE_LOOKUP, useValue: { getById: vi.fn(() => of(recipe)) } },
        ],
    });
    const vm = TestBed.inject(RecipePlanFacade);
    await settleAsync();
    expect(vm.error()).toBeNull();
    return { vm, api, close, error };
}

describe('Adding a recipe to a meal plan', () => {
    it('chooses the active personal plan and skips occupied meals by default', async () => {
        const active = { ...plan, isActive: true, startDate: null };
        const { vm, api, close } = await setupAsync([{ ...plan, id: entityId<'meal-plan'>('other') }, active]);
        expect(vm.planId()).toBe(plan.id);
        vm.toggleDay(2);
        vm.setServings(2);
        expect(vm.days()[1]).toMatchObject({ selected: true, replace: false, total: 950 });
        vm.save();
        expect(api.addRecipe).toHaveBeenCalledWith(
            plan.id,
            {
                recipeId,
                expectedRecipeRevision: servingRevision,
                expectedRevision: plan.revision,
                mealType: 'Breakfast',
                days: [{ day: 1, servings: 2, replace: false }],
            },
            expect.any(String),
        );
        expect(close).toHaveBeenCalledWith({ id: plan.id, day: 1 });
    });

    it('uses each calendar goal and subtracts only the explicitly replaced breakfast', async () => {
        const { vm, api } = await setupAsync();
        vm.toggleDay(2);
        vm.setReplace(2, true);
        expect(vm.nutrition()).toMatchObject({ calories: 320, proteins: 6.2 });
        expect(vm.days()[0]).toMatchObject({ goal: 2200, total: 320 });
        expect(vm.days()[1]).toMatchObject({ goal: 2100, before: 550, total: 870, replace: true });
        vm.save();
        expect(api.addRecipe).toHaveBeenCalledWith(
            plan.id,
            expect.objectContaining({
                days: [
                    { day: 1, servings: 1, replace: false },
                    { day: 2, servings: 1, replace: true },
                ],
            }),
            expect.any(String),
        );
    });

    it('does not transfer replacement permission across meals or a deselection', async () => {
        const { vm } = await setupAsync();
        vm.toggleDay(1);
        vm.toggleDay(2);
        expect(vm.canSave()).toBe(false);
        vm.setReplace(2, true);
        expect(vm.canSave()).toBe(true);
        vm.selectMeal('Lunch');
        expect(vm.canSave()).toBe(false);
        vm.setReplace(2, true);
        vm.toggleDay(2);
        vm.toggleDay(2);
        expect(vm.canSave()).toBe(false);
    });

    it('rejects ambiguous replacements and blocks plans without an edit revision', async () => {
        const { vm, api } = await setupAsync([{ ...plan, revision: null, days: [{ ...tuesday, meals: [breakfast, breakfast] }] }]);
        vm.toggleDay(2);
        vm.setReplace(2, true);
        expect(vm.days()[1]).toMatchObject({ replace: false, occupied: { blocked: true } });
        expect(vm.readOnlyPlan()).toBe(true);
        vm.save();
        expect(api.addRecipe).not.toHaveBeenCalled();
    });
});

describe('Personal plan creation and retries', () => {
    it('creates a first undated week with only the selected days and the returned preview revision', async () => {
        const { vm, api } = await setupAsync([]);
        expect(vm.days()).toHaveLength(DAYS_IN_WEEK);
        expect(vm.days()[0]).toMatchObject({ date: '', goal: 2000 });
        vm.name.set('  ');
        expect(vm.canSave()).toBe(false);
        vm.name.set('  New week  ');
        vm.selectMeal('Dinner');
        vm.toggleDay(2);
        api.previewPersonal.mockReturnValue(of({ ...preview, plan: { days: [...preview.plan.days, ...preview.plan.days] } }));
        vm.save();
        const draft = { name: 'New week', meals: [1, 2].map(day => ({ day, servings: 1, recipeId, mealType: 'Dinner' })) };
        expect(api.previewPersonal).toHaveBeenCalledWith(draft);
        expect(api.createPersonal).toHaveBeenCalledWith(draft, preview.revision, expect.any(String));
        expect(api.addRecipe).not.toHaveBeenCalled();
    });

    it('requires fresh confirmation when the serving changed between display and preview', async () => {
        const { vm, api, error, close } = await setupAsync([]);
        api.previewPersonal.mockReturnValue(
            of({ ...preview, plan: { days: [{ meals: [{ recipeId, recipeServingRevision: 'newer' }] }] } }),
        );
        vm.save();
        await settleAsync();
        expect(api.createPersonal).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledOnce();
        expect(close).not.toHaveBeenCalled();
    });

    it('retries a lost create response with the original preview and request', async () => {
        const { vm, api, close } = await setupAsync([]);
        let lost = true;
        api.createPersonal.mockReturnValue(defer(() => (lost ? throwError(() => new HttpErrorResponse({ status: 0 })) : of(plan))));
        vm.save();
        expect(close).not.toHaveBeenCalled();
        lost = false;
        vm.save();
        expect(api.previewPersonal).toHaveBeenCalledOnce();
        expect(api.createPersonal).toHaveBeenCalledOnce();
        expect(close).toHaveBeenCalledOnce();
    });

    it('reloads the chosen plan and clears replacements after a conflict', async () => {
        const second = { ...plan, id: entityId<'meal-plan'>('second') };
        const { vm, api, close, error } = await setupAsync([plan, second]);
        vm.selectPlan(second.id);
        await settleAsync();
        vm.toggleDay(2);
        vm.setReplace(2, true);
        api.addRecipe.mockReturnValue(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
        vm.save();
        await settleAsync();
        expect(api.getById).toHaveBeenLastCalledWith(second.id);
        expect(vm.planId()).toBe(second.id);
        expect(vm.days()[1]?.replace).toBe(false);
        expect(error).toHaveBeenCalledOnce();
        expect(close).not.toHaveBeenCalled();
    });
});
