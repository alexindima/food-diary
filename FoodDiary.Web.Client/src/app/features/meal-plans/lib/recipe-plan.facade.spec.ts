import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { defer, type Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { UserService } from '../../../shared/api/user.service';
import { SessionEventsService } from '../../../shared/auth/session-events.service';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { NUTRITION_GOAL_LOOKUP } from '../../goals/contracts/nutrition-goal-lookup';
import { RECIPE_LOOKUP } from '../../recipes/contracts/recipe-lookup';
import { MealPlanService } from '../api/meal-plan.service';
import { RecipePlanDialogComponent } from '../dialogs/recipe-plan/recipe-plan-dialog';
import type { MealPlan } from '../models/meal-plan.data';
import { planDayNumber, planDurationDays, plannedMealTypeFromStored, plannedServings } from '../models/meal-plan-values';
import { DAYS_IN_WEEK } from './plan-calendar';
import { type RecipePlanData, RecipePlanFacade } from './recipe-plan.facade';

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
type LoadedRecipe = Omit<typeof recipe, 'servingRevision'> & { servingRevision?: string };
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

type PlanServices = {
    api: TestPlanApi;
    close: Mock;
    error: Mock;
    success: Mock;
    action: Subject<void>;
    getRecipe: Mock<() => Observable<LoadedRecipe>>;
    getGoals: Mock<() => Observable<typeof goals>>;
};

function configure(plans: MealPlan[], data?: RecipePlanData): PlanServices {
    const close = vi.fn();
    const error = vi.fn();
    const action = new Subject<void>();
    const success = vi.fn(() => ({ onAction: (): Subject<void> => action }));
    const getRecipe = vi.fn<() => Observable<LoadedRecipe>>(() => of(recipe));
    const getGoals = vi.fn(() => of(goals));
    const api = new TestPlanApi();
    api.plans = plans;
    TestBed.configureTestingModule({
        providers: [
            RecipePlanFacade,
            provideRouter([]),
            provideTranslateTesting(),
            { provide: UserService, useValue: { user: signal({}) } },
            { provide: FD_UI_DIALOG_DATA, useValue: data ?? { recipeId } },
            { provide: FdUiDialogRef, useValue: { close, acquireDismissalLock: vi.fn(() => vi.fn()) } },
            { provide: FdUiToastService, useValue: { error, success } },
            { provide: MealPlanService, useValue: api },
            { provide: NUTRITION_GOAL_LOOKUP, useValue: getGoals },
            { provide: RECIPE_LOOKUP, useValue: { getById: getRecipe } },
        ],
    });
    return { api, close, error, success, action, getRecipe, getGoals };
}

async function setupAsync(plans: MealPlan[] = [plan]): Promise<PlanServices & { vm: RecipePlanFacade }> {
    const services = configure(plans);
    const vm = TestBed.inject(RecipePlanFacade);
    await settleAsync();
    expect(vm.error()).toBeNull();
    return { vm, ...services };
}

describe('Recipe plan loading and selection', () => {
    it('renders the actual dialog without a cover or goals and keeps the requested date', async () => {
        const { getGoals, success, close } = configure([plan], { recipeId, planId: plan.id, day: 2 });
        getGoals.mockReturnValue(throwError(() => new Error('offline')));
        const fixture = TestBed.createComponent(RecipePlanDialogComponent);
        fixture.detectChanges();
        await settleAsync();
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const vm = fixture.debugElement.injector.get(RecipePlanFacade);
        expect(host.querySelector('.dish h3')?.textContent).toContain('Soup');
        expect(host.querySelector('.dish .illustration')).toBeInstanceOf(HTMLElement);
        expect(vm.days()[1]).toMatchObject({ selected: true, goal: null });
        vm.setReplace(2, true);
        vm.setReplace(2, false);
        expect(vm.canSave()).toBe(false);
        vm.setReplace(2, true);
        vm.save();
        expect(success).toHaveBeenCalledWith('MEAL_PLANS.RECIPE_STATUS.SAVED', expect.objectContaining({ action: undefined }));
        expect(close).toHaveBeenCalledWith({ id: plan.id, day: 2 });
    });

    it('keeps the preview empty until the recipe loads and rejects a missing serving revision', async () => {
        const source = new Subject<LoadedRecipe>();
        const { getRecipe, api } = configure([]);
        getRecipe.mockReturnValue(source);
        const vm = TestBed.inject(RecipePlanFacade);
        TestBed.tick();
        expect(vm.loading()).toBe(true);
        expect(vm.error()).toBeNull();
        expect(vm.recipe()).toBeNull();
        expect(vm.nutrition().calories).toBeNull();
        source.next({ ...recipe, servingRevision: undefined });
        source.complete();
        await settleAsync();
        expect(vm.error()).toBe('MEAL_PLANS.RECIPE_STATUS.NO_RECIPE');
        vm.save();
        expect(api.previewPersonal).not.toHaveBeenCalled();
    });

    it('recovers from an unexpected page and omits curated plans on subsequent pages', async () => {
        const { api } = configure([plan]);
        api.getPage.mockReturnValueOnce(of({ page: 2, totalPages: 2, data: [plan] }));
        const vm = TestBed.inject(RecipePlanFacade);
        await settleAsync();
        expect(vm.error()).toBe('MEAL_PLANS.RECIPE_STATUS.LOAD_FAILED');
        expect(vm.plans()).toEqual([]);
        api.getPage
            .mockReturnValueOnce(of({ page: 1, totalPages: 2, data: [plan] }))
            .mockReturnValueOnce(of({ page: 2, totalPages: 2, data: [{ ...plan, isCurated: true }] }));
        vm.retry();
        await settleAsync();
        expect(vm.plans()).toEqual([plan]);
        expect(vm.error()).toBeNull();
    });
});

describe('Recipe plan edits and cancellation', () => {
    it('uses manual energy, falls back to computed protein and prevents replacing hidden slots', async () => {
        const details = { ...recipe, isNutritionAutoCalculated: false, manualCalories: 900, imageUrl: 'https://example.org/cover.jpg' };
        const hidden = { ...tuesday, hasUnavailableMeals: true };
        const nextDay = 3;
        const unknown = { ...tuesday, dayNumber: planDayNumber(nextDay), meals: [{ ...breakfast, recipeName: null, calories: null }] };
        const { getRecipe } = configure([{ ...plan, days: [hidden, unknown] }]);
        getRecipe.mockReturnValue(of(details));
        const vm = TestBed.inject(RecipePlanFacade);
        await settleAsync();
        expect(vm.recipe()?.imageUrl).toBe(details.imageUrl);
        expect(vm.nutrition()).toMatchObject({ calories: 450, proteins: 6.2 });
        vm.toggleDays([2, nextDay]);
        vm.setReplace(2, true);
        expect(vm.days()[1]).toMatchObject({ before: null, total: null, replace: false, occupied: { blocked: true } });
        expect(vm.days()[2]?.occupied).toMatchObject({ name: '', calories: null });
    });

    it('ignores stale selections, locks editing during a save, and opens the saved day from its toast', async () => {
        const { vm, api, action, close } = await setupAsync();
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const response = new Subject<MealPlan>();
        api.addRecipe.mockReturnValue(response);
        vm.selectPlan('missing');
        vm.selectMeal('Breakfast');
        const fractionalServing = 1.5;
        vm.setServings(fractionalServing);
        vm.save();
        vm.selectPlan(null);
        vm.selectMeal('Snack');
        vm.toggleDay(2);
        vm.setServings(2);
        vm.close();
        expect(close).not.toHaveBeenCalled();
        expect(vm.planId()).toBe(plan.id);
        expect(vm.mealType()).toBe('Breakfast');
        expect(vm.days()[1]?.selected).toBe(false);
        expect(vm.servings()).toBe(1);
        response.next(plan);
        response.complete();
        expect(navigate).not.toHaveBeenCalled();
        action.next();
        expect(navigate).toHaveBeenCalledWith(['/meal-plans', plan.id], { queryParams: { day: 1 } });
    });

    it('keeps the draft editable on a rejected save and closes when the session expires', async () => {
        const { vm, api, close, error } = await setupAsync();
        api.addRecipe.mockReturnValue(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.BadRequest })));
        vm.save();
        expect(error).toHaveBeenCalledOnce();
        expect(vm.canSave()).toBe(true);
        vm.selectPlan(null);
        expect(vm.planId()).toBeNull();
        TestBed.inject(SessionEventsService).notifySessionEnded();
        expect(close).toHaveBeenCalledOnce();
    });

    it('lets the user close an unsaved draft without creating a plan', async () => {
        const { vm, close, api } = await setupAsync([]);
        vm.close();
        expect(close).toHaveBeenCalledOnce();
        expect(api.createPersonal).not.toHaveBeenCalled();
    });
});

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
