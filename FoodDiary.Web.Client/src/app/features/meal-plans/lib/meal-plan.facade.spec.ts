import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EMPTY, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../testing/async-testing';
import { SessionEventsService } from '../../../shared/auth/session-events.service';
import type { PageOf } from '../../../shared/models/page-of.data';
import { MeasurementUnit } from '../../../shared/models/product.data';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { QuickMealService } from '../../meals/contracts/quick-meal';
import { PRODUCT_LOOKUP } from '../../products/contracts/product-lookup';
import { RECIPE_LOOKUP } from '../../recipes/contracts/recipe-lookup';
import { MealPlanService } from '../api/meal-plan.service';
import type { MealPlan, MealPlanMeal, MealPlanProduct, MealPlanSummary } from '../models/meal-plan.data';
import { planDurationDaysFromStored, plannedMealTypeFromStored, plannedServingsFromStored } from '../models/meal-plan-values';
import { MealPlanListFacade } from './list/meal-plan-list.facade';
import { type MealPlanListQuery, mealPlanListQueryKey } from './list/meal-plan-list-query';
import { MEAL_PLAN_LIST_QUERY_STATE, type MealPlanListQueryState } from './list/meal-plan-list-query-state';
import { MealPlanFacade } from './meal-plan.facade';

const PAGE_SIZE = 50;
const MULTI_PAGE_TOTAL = PAGE_SIZE + 1;
const OUT_OF_RANGE_PAGE = 99;
const WAIT_ATTEMPTS = 20;
const PLAN_DAYS = 7;
const TARGET_CALORIES = 1800;
const TOTAL_RECIPES = 21;

type MealPlanServiceMock = {
    deletePlan: ReturnType<typeof vi.fn>;
    adopt: ReturnType<typeof vi.fn>;
    getPage: ReturnType<typeof vi.fn>;
    getById: ReturnType<typeof vi.fn>;
};

let facade: MealPlanFacade;
let listFacade: MealPlanListFacade;
let mealPlanService: MealPlanServiceMock;
const recipeLookup = { getById: vi.fn() };
const productLookup = vi.fn();
const quickMeal = { hasItems: signal(false), addRecipe: vi.fn(), addProduct: vi.fn(), updateDetails: vi.fn() };

beforeEach(() => {
    TestBed.resetTestingModule();
    recipeLookup.getById.mockReset().mockReturnValue(of({ id: 'recipe-1' }));
    productLookup.mockReset();
    quickMeal.addProduct.mockReset().mockReturnValue(true);
    quickMeal.hasItems.set(false);
    quickMeal.addRecipe.mockReset().mockReturnValue(true);
    quickMeal.updateDetails.mockReset();
    mealPlanService = {
        deletePlan: vi.fn(() => of(void 0)),
        getPage: vi.fn(() => of({ data: [createSummary()], page: 1, limit: PAGE_SIZE, totalPages: 1, totalItems: 1 })),
        getById: vi.fn(() => of(createMealPlan())),
        adopt: vi.fn(() => of(createMealPlan())),
    };

    const initial: MealPlanListQuery = { page: 1, dietType: null, source: 'all' };
    const current = signal(initial, { equal: (left, right) => mealPlanListQueryKey(left) === mealPlanListQueryKey(right) });
    const commitAsync = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
    const catalogueRoute: MealPlanListQueryState = {
        initial,
        current,
        changes: EMPTY,
        isCurrent: query => mealPlanListQueryKey(query) === mealPlanListQueryKey(current()),
        writeAsync: async (query): Promise<boolean> => {
            current.set(query);
            return commitAsync();
        },
        normalizePageAsync: vi.fn().mockResolvedValue(false),
    };
    TestBed.configureTestingModule({
        providers: [
            MealPlanFacade,
            MealPlanListFacade,
            { provide: MealPlanService, useValue: mealPlanService },
            { provide: RECIPE_LOOKUP, useValue: recipeLookup },
            { provide: PRODUCT_LOOKUP, useValue: productLookup },
            { provide: QuickMealService, useValue: quickMeal },
            { provide: MEAL_PLAN_LIST_QUERY_STATE, useValue: catalogueRoute },
        ],
    });

    facade = TestBed.inject(MealPlanFacade);
    listFacade = TestBed.inject(MealPlanListFacade);
});

describe('MealPlanFacade request lifetime', () => {
    it('unsubscribes catalogue and detail reads on owner destruction', async () => {
        const page = new Subject<PageOf<MealPlanSummary>>();
        const detail = new Subject<MealPlan>();
        mealPlanService.getPage.mockReturnValue(page);
        mealPlanService.getById.mockReturnValue(detail);
        facade.loadPlan(entityId<'meal-plan'>('plan-1'));
        await waitForAsync(() => page.observed && detail.observed);
        expect([page.observed, detail.observed]).toEqual([true, true]);

        TestBed.resetTestingModule();

        expect([page.observed, detail.observed]).toEqual([false, false]);
    });

    it('unsubscribes obsolete catalogue and detail reads after selection changes', async () => {
        const page = new Subject<PageOf<MealPlanSummary>>();
        const detail = new Subject<MealPlan>();
        mealPlanService.getPage.mockReturnValueOnce(page);
        mealPlanService.getById
            .mockReturnValueOnce(detail)
            .mockReturnValueOnce(of({ ...createMealPlan(), id: entityId<'meal-plan'>('plan-2') }));
        facade.loadPlan(entityId<'meal-plan'>('plan-1'));
        await waitForAsync(() => page.observed && detail.observed);
        listFacade.loadPlans('Vegan');
        facade.loadPlan(entityId<'meal-plan'>('plan-2'));
        await waitForAsync(() => facade.selectedPlan()?.id === 'plan-2' && !listFacade.isLoading());

        expect([page.observed, detail.observed]).toEqual([false, false]);
        expect(facade.selectedPlan()?.id).toBe('plan-2');
    });

    it('does not normalize a late catalogue response after its owner is destroyed', async () => {
        TestBed.resetTestingModule();
        const query: MealPlanListQuery = { page: OUT_OF_RANGE_PAGE, dietType: null, source: 'all' };
        const pending = new Subject<PageOf<MealPlanSummary>>();
        mealPlanService.getPage.mockReturnValue(pending);
        const writeAsync = vi.fn().mockResolvedValue(true);
        TestBed.configureTestingModule({
            providers: [
                MealPlanListFacade,
                { provide: MealPlanService, useValue: mealPlanService },
                {
                    provide: MEAL_PLAN_LIST_QUERY_STATE,
                    useValue: {
                        initial: query,
                        current: signal(query),
                        changes: EMPTY,
                        isCurrent: (): boolean => true,
                        writeAsync,
                        normalizePageAsync: vi.fn().mockResolvedValue(false),
                    },
                },
            ],
        });
        listFacade = TestBed.inject(MealPlanListFacade);
        await waitForAsync(() => pending.observed);
        expect(pending.observed).toBe(true);
        writeAsync.mockClear();
        TestBed.resetTestingModule();
        pending.next(createPage(OUT_OF_RANGE_PAGE, 1));
        pending.complete();
        await waitForAsyncTasksAsync();

        expect(writeAsync).not.toHaveBeenCalled();
    });
});

describe('MealPlanFacade selection action lifetime', () => {
    it.each(['adopt', 'deletePlan'] as const)('cancels %s callbacks when another plan is selected', async action => {
        mealPlanService.getById.mockReturnValueOnce(of({ ...createMealPlan(), isCurated: false }));
        facade.loadPlan(entityId<'meal-plan'>('plan-1'));
        await waitForAsync(() => facade.selectedPlan() !== null);
        const pending = new Subject<MealPlan | void>();
        mealPlanService[action].mockReturnValueOnce(pending);
        const success = vi.fn();
        facade[action](entityId<'meal-plan'>('plan-1'), success);
        mealPlanService.getById.mockReturnValueOnce(of({ ...createMealPlan(), id: entityId<'meal-plan'>('plan-2') }));
        facade.loadPlan(entityId<'meal-plan'>('plan-2'));
        await waitForAsync(() => facade.selectedPlan()?.id === 'plan-2');

        expect(pending.observed).toBe(false);
        expect(facade.pendingAction()).toBeNull();
        pending.next(action === 'adopt' ? createMealPlan() : undefined);
        pending.complete();
        expect(success).not.toHaveBeenCalled();
        expect(facade.selectedPlan()?.id).toBe('plan-2');
        expect(facade.actionErrorKey()).toBeNull();
    });

    it('finishes adding a recipe when the same meal plan is selected again', async () => {
        const planId = entityId<'meal-plan'>('plan-1');
        facade.loadPlan(planId);
        await waitForAsync(() => facade.selectedPlan()?.id === planId);
        const recipe = { id: 'recipe-1' };
        const lookup = new Subject<typeof recipe>();
        recipeLookup.getById.mockReturnValueOnce(lookup);
        const meal = createPlannedMeal();
        const selectedDate = '2028-02-29';
        facade.addMealToDiary(meal, selectedDate);

        facade.loadPlan(planId);
        expect(facade.addingMealId()).toBe(meal.id);
        expect(lookup.observed).toBe(true);
        lookup.next(recipe);
        lookup.complete();

        expect(quickMeal.addRecipe).toHaveBeenCalledExactlyOnceWith(recipe, meal.servings);
        expect(quickMeal.updateDetails).toHaveBeenCalledExactlyOnceWith({ date: selectedDate, mealType: 'BREAKFAST' });
        expect(facade.addingMealId()).toBeNull();
        expect(facade.actionErrorKey()).toBeNull();
    });

    it('cancels an old recipe lookup without applying its error to the new plan', async () => {
        facade.loadPlan(entityId<'meal-plan'>('plan-1'));
        await waitForAsync(() => facade.selectedPlan() !== null);
        const pending = new Subject<null>();
        recipeLookup.getById.mockReturnValueOnce(pending);
        facade.addMealToDiary(createPlannedMeal(), '2028-02-29');
        mealPlanService.getById.mockReturnValueOnce(of({ ...createMealPlan(), id: entityId<'meal-plan'>('plan-2') }));
        facade.loadPlan(entityId<'meal-plan'>('plan-2'));
        await waitForAsync(() => facade.selectedPlan()?.id === 'plan-2');

        expect(pending.observed).toBe(false);
        expect(facade.addingMealId()).toBeNull();
        pending.next(null);
        pending.complete();
        expect(quickMeal.addRecipe).not.toHaveBeenCalled();
        expect(quickMeal.updateDetails).not.toHaveBeenCalled();
        expect(facade.actionErrorKey()).toBeNull();
    });
});

describe('MealPlanFacade personal deletion', () => {
    it('rejects a curated plan and an unrelated selected id before issuing DELETE', async () => {
        facade.loadPlan(entityId<'meal-plan'>('plan-1'));
        await waitForAsync(() => facade.selectedPlan() !== null);
        facade.deletePlan(entityId<'meal-plan'>('plan-1'), vi.fn());
        facade.deletePlan(entityId<'meal-plan'>('other'), vi.fn());
        expect(mealPlanService.deletePlan).not.toHaveBeenCalled();
    });

    it('reloads the personal plan on a stale delete without retrying or leaving the page', async () => {
        const plan = { ...createMealPlan(), isCurated: false };
        mealPlanService.getById.mockReturnValueOnce(of(plan)).mockReturnValueOnce(of({ ...plan, isActive: true }));
        mealPlanService.deletePlan.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
        facade.loadPlan(plan.id);
        await waitForAsync(() => facade.selectedPlan() !== null);
        const onSuccess = vi.fn();
        facade.deletePlan(plan.id, onSuccess);
        await waitForAsync(() => facade.selectedPlan()?.isActive === true);
        facade.deletePlan(plan.id, onSuccess);
        expect(mealPlanService.deletePlan).toHaveBeenCalledExactlyOnceWith(plan.id, 'none');
        expect(facade.actionErrorKey()).toBe('MEAL_PLANS.UI.SCHEDULE_CONFLICT');
        expect(onSuccess).not.toHaveBeenCalled();
    });

    it('locks repeated actions while deleting, reports errors and permits retry without losing the plan', async () => {
        mealPlanService.getById.mockReturnValue(of({ ...createMealPlan(), isCurated: false }));
        facade.loadPlan(entityId<'meal-plan'>('plan-1'));
        await waitForAsync(() => facade.selectedPlan() !== null);
        const response = new Subject<void>();
        mealPlanService.deletePlan.mockReturnValueOnce(response);
        const onSuccess = vi.fn();
        facade.deletePlan(entityId<'meal-plan'>('plan-1'), onSuccess);
        facade.deletePlan(entityId<'meal-plan'>('plan-1'), onSuccess);
        facade.adopt(entityId<'meal-plan'>('plan-1'), vi.fn());
        expect(facade.pendingAction()).toBe('delete');
        expect(mealPlanService.deletePlan).toHaveBeenCalledOnce();
        expect(mealPlanService.adopt).not.toHaveBeenCalled();
        response.error(new Error('Unavailable'));
        expect(facade.pendingAction()).toBeNull();
        expect(facade.actionErrorKey()).toBe('MEAL_PLANS.ERROR_DELETE');
        expect(facade.selectedPlan()?.id).toBe('plan-1');
        expect(onSuccess).not.toHaveBeenCalled();
        facade.deletePlan(entityId<'meal-plan'>('plan-1'), onSuccess);
        expect(facade.actionErrorKey()).toBeNull();
        expect(onSuccess).toHaveBeenCalledOnce();
        await waitForAsync(() => facade.selectedPlan() === null);
    });
});

function createPlannedProduct(): MealPlanProduct {
    return {
        id: entityId<'meal-plan-product'>('plan-milk'),
        productId: entityId<'product'>('milk'),
        name: 'Milk',
        amount: 125.5,
        unit: MeasurementUnit.ML,
        mealType: plannedMealTypeFromStored('Snack'),
    };
}

describe('MealPlanFacade product drafts', () => {
    const item = createPlannedProduct();
    const milk = { id: item.productId, baseUnit: item.unit };
    const date = '2028-02-29';

    it('keeps fractional product amounts, meal type and scheduled date in a single draft', () => {
        const pending = new Subject<typeof milk>();
        productLookup.mockReturnValue(pending);
        facade.addProductToDiary(item, date);
        facade.addProductToDiary(item, date);
        facade.addMealToDiary(createPlannedMeal(), date);
        expect(productLookup).toHaveBeenCalledExactlyOnceWith(item.productId);
        expect(recipeLookup.getById).not.toHaveBeenCalled();
        expect(facade.addingMealId()).toBe(item.id);
        pending.next(milk);
        expect(quickMeal.addProduct).toHaveBeenCalledExactlyOnceWith(milk, item.amount);
        expect(quickMeal.updateDetails).toHaveBeenCalledExactlyOnceWith({ date, mealType: 'SNACK' });
        expect(facade.addingMealId()).toBeNull();
    });

    it('leaves the draft date alone when the plan has no start date', () => {
        productLookup.mockReturnValue(of(milk));
        facade.addProductToDiary(item, '');
        expect(quickMeal.updateDetails).toHaveBeenCalledExactlyOnceWith({ mealType: 'SNACK' });
    });

    it.each([1, undefined])('guards revision zero even when the product unit is unchanged (%s)', measurementRevision => {
        productLookup.mockReturnValue(of({ ...milk, measurementRevision }));
        facade.addProductToDiary({ ...item, measurementRevision: 0 }, '');
        expect(facade.actionErrorKey()).toBe('NUTRITION_COMPLETENESS.DRAFT_SOURCE_CHANGED');
        expect(quickMeal.addProduct).not.toHaveBeenCalled();
        expect(quickMeal.updateDetails).not.toHaveBeenCalled();
    });

    it('does not change meal details when a matching product is refused by the draft', () => {
        const product = { ...milk, measurementRevision: 0 };
        productLookup.mockReturnValue(of(product));
        quickMeal.addProduct.mockReturnValueOnce(false);
        facade.addProductToDiary({ ...item, measurementRevision: 0 }, '');
        expect(quickMeal.addProduct).toHaveBeenCalledExactlyOnceWith(product, item.amount);
        expect(quickMeal.updateDetails).not.toHaveBeenCalled();
    });

    it('does not replace a draft created before or during product lookup', () => {
        const pending = new Subject<typeof milk>();
        quickMeal.hasItems.set(true);
        facade.addProductToDiary(item, date);
        expect(productLookup).not.toHaveBeenCalled();
        quickMeal.hasItems.set(false);
        productLookup.mockReturnValue(pending);
        facade.addProductToDiary(item, date);
        quickMeal.hasItems.set(true);
        pending.next(milk);
        expect(facade.actionErrorKey()).toBe('MEAL_PLANS.FINISH_DRAFT');
        expect(quickMeal.addProduct).not.toHaveBeenCalled();
        expect(quickMeal.updateDetails).not.toHaveBeenCalled();
    });

    it('does not transfer a pending product after a plan or session change', () => {
        const pending = new Subject<typeof milk>();
        productLookup.mockReturnValue(pending);
        facade.addProductToDiary(item, date);
        facade.loadPlan(entityId<'meal-plan'>('other'));
        expect(pending.observed).toBe(false);
        facade.addProductToDiary(item, date);
        TestBed.inject(SessionEventsService).notifySessionEnded();
        expect(pending.observed).toBe(false);
        expect(facade.addingMealId()).toBeNull();
        expect(quickMeal.addProduct).not.toHaveBeenCalled();
    });

    it('rejects inaccessible products and incompatible measurement units before creating a draft', () => {
        productLookup.mockReturnValueOnce(of(null)).mockReturnValueOnce(of({ ...milk, baseUnit: MeasurementUnit.G }));
        facade.addProductToDiary(item, date);
        expect(facade.actionErrorKey()).toBe('MEAL_PLANS.UI.RECIPE_UNAVAILABLE');
        facade.addProductToDiary(item, date);
        expect(facade.actionErrorKey()).toBe('NUTRITION_COMPLETENESS.PRODUCT_CHANGED');
        expect(quickMeal.addProduct).not.toHaveBeenCalled();
        expect(quickMeal.updateDetails).not.toHaveBeenCalled();
    });
});

describe('MealPlanFacade recipe drafts', () => {
    it.each(['changed', undefined])('rejects a recipe when its displayed serving revision is no longer available (%s)', servingRevision => {
        const meal = { ...createPlannedMeal(), recipeServingRevision: 'shown' };
        recipeLookup.getById.mockReturnValue(of({ id: meal.recipeId, servingRevision }));
        facade.addMealToDiary(meal, '');
        expect(facade.actionErrorKey()).toBe('NUTRITION_COMPLETENESS.DRAFT_SOURCE_CHANGED');
        expect(quickMeal.addRecipe).not.toHaveBeenCalled();
        expect(quickMeal.updateDetails).not.toHaveBeenCalled();
    });

    it('sets details only after a matching recipe has been accepted by the draft', () => {
        const meal = { ...createPlannedMeal(), recipeServingRevision: 'shown' };
        const recipe = { id: meal.recipeId, servingRevision: meal.recipeServingRevision };
        recipeLookup.getById.mockReturnValue(of(recipe));
        quickMeal.addRecipe.mockReturnValueOnce(false);
        facade.addMealToDiary(meal, '');
        expect(quickMeal.addRecipe).toHaveBeenCalledExactlyOnceWith(recipe, meal.servings);
        expect(quickMeal.updateDetails).not.toHaveBeenCalled();
        facade.addMealToDiary(meal, '');
        expect(quickMeal.updateDetails).toHaveBeenCalledExactlyOnceWith({ mealType: 'BREAKFAST' });
    });

    it('cancels pending draft additions when the local session is invalidated', () => {
        const pending = new Subject<never>();
        recipeLookup.getById.mockReturnValue(pending);
        facade.addMealToDiary(createPlannedMeal(), '');
        expect(pending.observed).toBe(true);
        TestBed.inject(SessionEventsService).notifyLocalSessionInvalidating();
        expect(pending.observed).toBe(false);
        expect(facade.addingMealId()).toBeNull();
        expect(quickMeal.addRecipe).not.toHaveBeenCalled();
    });

    it('keeps the default draft date when adding a recipe from an unscheduled plan', () => {
        facade.addMealToDiary(createPlannedMeal(), '');
        expect(quickMeal.addRecipe).toHaveBeenCalledWith({ id: 'recipe-1' }, 2);
        expect(quickMeal.updateDetails).toHaveBeenCalledExactlyOnceWith({ mealType: 'BREAKFAST' });
    });
    it('preserves an existing diary draft and reports an unavailable recipe', () => {
        const meal = createPlannedMeal();
        quickMeal.hasItems.set(true);
        facade.addMealToDiary(meal, '2028-02-29');
        expect(recipeLookup.getById).not.toHaveBeenCalled();
        quickMeal.hasItems.set(false);
        recipeLookup.getById.mockReturnValueOnce(of(null));
        facade.addMealToDiary(meal, '2028-02-29');
        expect(quickMeal.addRecipe).not.toHaveBeenCalled();
        expect(quickMeal.updateDetails).not.toHaveBeenCalled();
        expect(facade.actionErrorKey()).toBe('MEAL_PLANS.ERROR_ADD_MEAL');
    });
});

describe('MealPlanFacade', () => {
    it('loads meal plans with selected diet type filter', async () => {
        await waitForAsync(() => listFacade.plans().length > 0);
        listFacade.loadPlans('Keto');

        await waitForAsync(() => listFacade.plans().length > 0);

        expect(mealPlanService.getPage).toHaveBeenLastCalledWith('Keto', 1, PAGE_SIZE, true);
        expect(listFacade.plans()).toEqual([createSummary()]);
    });

    it('loads selected plan detail and ignores empty ids', async () => {
        expect(facade.selectedPlan()).toBeNull();

        facade.loadPlan(entityId<'meal-plan'>(''));
        await waitForAsync(() => mealPlanService.getById.mock.calls.length === 0);
        expect(facade.selectedPlan()).toBeNull();

        facade.loadPlan(entityId<'meal-plan'>('plan-1'));
        await waitForAsync(() => facade.selectedPlan() !== null);

        expect(mealPlanService.getById).toHaveBeenCalledWith('plan-1');
        expect(facade.selectedPlan()).toEqual(createMealPlan());
    });

    it('runs success callback after adopting a meal plan', () => {
        const onSuccess = vi.fn();

        facade.adopt(entityId<'meal-plan'>('plan-1'), onSuccess);

        expect(mealPlanService.adopt).toHaveBeenCalledWith('plan-1');
        expect(onSuccess).toHaveBeenCalledOnce();
    });

    it('recovers from catalog failure while preserving the diet filter', async () => {
        await waitForAsync(() => listFacade.plans().length > 0);
        mealPlanService.getPage.mockReturnValueOnce(throwError(() => new Error('Unavailable')));
        listFacade.loadPlans('Keto');
        await waitForAsync(() => listFacade.hasLoadError());
        expect(listFacade.hasLoadError()).toBe(true);
        expect(listFacade.plans()).toEqual([]);

        listFacade.retryPlans();
        await waitForAsync(() => listFacade.plans().length > 0);
        expect(listFacade.hasLoadError()).toBe(false);
        expect(mealPlanService.getPage).toHaveBeenLastCalledWith('Keto', 1, PAGE_SIZE, true);
        expect(listFacade.plans()).toEqual([createSummary()]);
    });
});

describe('MealPlanListFacade pagination', () => {
    beforeEach(() => {
        mealPlanService.getPage.mockReset();
        mealPlanService.getPage.mockReturnValue(of(createPage(1, MULTI_PAGE_TOTAL)));
    });
    it('retains the visible cards only during a refresh of the same page', async () => {
        await waitForAsync(() => listFacade.totalItems() === MULTI_PAGE_TOTAL);
        TestBed.tick();
        const visible = listFacade.plans();
        const refresh = new Subject<PageOf<MealPlanSummary>>();
        mealPlanService.getPage.mockReturnValueOnce(refresh);
        listFacade.retryPlans();
        await waitForAsync(() => listFacade.isLoading());
        expect(listFacade.plans()).toBe(visible);
        refresh.next(createPage(1, MULTI_PAGE_TOTAL));
        refresh.complete();
    });
    it('keeps pagination while loading and retries the requested page after failure', async () => {
        await waitForAsync(() => listFacade.totalItems() === MULTI_PAGE_TOTAL);
        const pending = new Subject<PageOf<MealPlanSummary>>();
        mealPlanService.getPage.mockReturnValueOnce(pending);
        listFacade.changePage(1);
        await waitForAsync(() => listFacade.isLoading());
        expect(listFacade.totalItems()).toBe(MULTI_PAGE_TOTAL);
        expect(mealPlanService.getPage).toHaveBeenLastCalledWith(undefined, 2, PAGE_SIZE, true);
        pending.error(new Error('Unavailable'));
        await waitForAsync(() => listFacade.hasLoadError());
        expect(listFacade.pageIndex()).toBe(1);
        expect(listFacade.totalItems()).toBe(MULTI_PAGE_TOTAL);
        mealPlanService.getPage.mockReturnValueOnce(of(createPage(2, MULTI_PAGE_TOTAL)));
        listFacade.retryPlans();
        await waitForAsync(() => listFacade.plans()[0]?.id === 'page-2');
        expect(mealPlanService.getPage).toHaveBeenLastCalledWith(undefined, 2, PAGE_SIZE, true);
        expect(listFacade.hasLoadError()).toBe(false);
    });

    it('resets pagination on filtering and ignores a late response from the previous filter', async () => {
        await waitForAsync(() => listFacade.totalItems() === MULTI_PAGE_TOTAL);
        const stalePage = new Subject<PageOf<MealPlanSummary>>();
        mealPlanService.getPage.mockReturnValueOnce(stalePage);
        listFacade.changePage(1);
        await waitForAsync(() => listFacade.isLoading());
        mealPlanService.getPage.mockReturnValueOnce(of(createPage(1, 1)));
        listFacade.loadPlans('Keto');
        await waitForAsync(() => listFacade.plans()[0]?.id === 'page-1');
        stalePage.next(createPage(2, MULTI_PAGE_TOTAL));
        await waitForAsyncTasksAsync();
        TestBed.tick();
        expect(listFacade.pageIndex()).toBe(0);
        expect(listFacade.totalItems()).toBe(1);
        expect(listFacade.plans()[0]?.id).toBe('page-1');
        expect(mealPlanService.getPage).toHaveBeenLastCalledWith('Keto', 1, PAGE_SIZE, true);
    });

    it('bounds page requests and avoids reloading the current page', async () => {
        mealPlanService.getPage.mockReturnValueOnce(of(createPage(1, MULTI_PAGE_TOTAL)));
        await waitForAsync(() => listFacade.totalItems() === MULTI_PAGE_TOTAL);
        listFacade.changePage(-1);
        TestBed.tick();
        expect(mealPlanService.getPage).toHaveBeenCalledOnce();
        mealPlanService.getPage.mockReturnValueOnce(of(createPage(2, MULTI_PAGE_TOTAL)));
        listFacade.changePage(OUT_OF_RANGE_PAGE);
        await waitForAsync(() => listFacade.plans()[0]?.id === 'page-2');
        expect(listFacade.pageIndex()).toBe(1);
        expect(mealPlanService.getPage).toHaveBeenLastCalledWith(undefined, 2, PAGE_SIZE, true);
    });

    it('keeps the current page when either active filter is selected again', async () => {
        await waitForAsync(() => listFacade.totalItems() === MULTI_PAGE_TOTAL);
        mealPlanService.getPage.mockReturnValueOnce(of(createPage(2, MULTI_PAGE_TOTAL)));
        listFacade.changePage(1);
        await waitForAsync(() => listFacade.plans()[0]?.id === 'page-2');

        listFacade.loadPlans(null);
        TestBed.tick();
        expect(listFacade.pageIndex()).toBe(1);
        listFacade.filterBySource('all');
        TestBed.tick();

        expect(listFacade.pageIndex()).toBe(1);
        expect(listFacade.plans()[0]?.id).toBe('page-2');
        expect(mealPlanService.getPage).toHaveBeenCalledTimes(2);
    });
});

describe('MealPlanListFacade catalogue navigation', () => {
    it('keeps the filtered catalogue available when normalizing and writing its URL fail', async () => {
        TestBed.resetTestingModule();
        const query: MealPlanListQuery = { page: 1, dietType: 'Keto', source: 'curated' };
        const routeState: MealPlanListQueryState = {
            initial: query,
            current: signal(query),
            changes: EMPTY,
            isCurrent: candidate => mealPlanListQueryKey(candidate) === mealPlanListQueryKey(query),
            normalizePageAsync: vi.fn().mockRejectedValue(new Error('Could not normalize the catalogue URL')),
            writeAsync: vi.fn().mockRejectedValue(new Error('Could not update the catalogue URL')),
        };
        TestBed.configureTestingModule({
            providers: [
                MealPlanListFacade,
                { provide: MealPlanService, useValue: mealPlanService },
                { provide: MEAL_PLAN_LIST_QUERY_STATE, useValue: routeState },
            ],
        });
        listFacade = TestBed.inject(MealPlanListFacade);
        await waitForAsync(() => listFacade.plans().length > 0);
        await waitForAsyncTasksAsync();

        expect(routeState.normalizePageAsync).toHaveBeenCalledOnce();
        expect(routeState.writeAsync).toHaveBeenCalledWith(query, { replaceUrl: false });
        expect(mealPlanService.getPage).toHaveBeenCalledExactlyOnceWith('Keto', 1, PAGE_SIZE, true);
        expect(listFacade.plans()).toEqual([createSummary()]);
        expect(listFacade.hasLoadError()).toBe(false);
    });
});

async function waitForAsync(predicate: () => boolean): Promise<void> {
    for (let attempt = 0; attempt < WAIT_ATTEMPTS; attempt++) {
        TestBed.tick();

        if (predicate()) {
            return;
        }

        await waitForAsyncTasksAsync();
    }
}

function createPlannedMeal(): MealPlanMeal {
    return {
        id: entityId<'meal-plan-meal'>('meal-1'),
        recipeId: entityId<'recipe'>('recipe-1'),
        mealType: plannedMealTypeFromStored('Breakfast'),
        servings: plannedServingsFromStored(2),
        calories: 200,
    };
}

function createSummary(): MealPlanSummary {
    return {
        id: entityId<'meal-plan'>('plan-1'),
        name: 'Keto plan',
        description: null,
        dietType: 'Keto',
        durationDays: planDurationDaysFromStored(PLAN_DAYS),
        targetCaloriesPerDay: TARGET_CALORIES,
        isCurated: true,
        totalRecipes: TOTAL_RECIPES,
    };
}

function createPage(page: number, totalItems: number): PageOf<MealPlanSummary> {
    return {
        data: [{ ...createSummary(), id: entityId<'meal-plan'>(`page-${page}`) }],
        page,
        limit: PAGE_SIZE,
        totalPages: Math.ceil(totalItems / PAGE_SIZE),
        totalItems,
    };
}

function createMealPlan(): MealPlan {
    return {
        ...createSummary(),
        days: [],
    };
}
