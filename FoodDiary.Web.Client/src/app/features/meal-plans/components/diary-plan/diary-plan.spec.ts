import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { assert, describe, expect, it, type Mock, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { UserService } from '../../../../shared/api/user.service';
import { MeasurementUnit } from '../../../../shared/models/product.data';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { BrowserStorageService } from '../../../../shared/platform/browser-storage.service';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import {
    PLANNED_MEAL_ACTIONS,
    type PlannedMealActions,
    type PlannedMealEntry,
    type PlannedProductEntry,
} from '../../../meals/contracts/planned-meal-actions';
import { RECIPE_LOOKUP } from '../../../recipes/contracts/recipe-lookup';
import { MealPlanService } from '../../api/meal-plan.service';
import { DiaryPlanFacade } from '../../lib/diary-plan.facade';
import type { MealPlan } from '../../models/meal-plan.data';
import {
    planDayNumber,
    planDurationDays,
    planDurationDaysFromStored,
    plannedMealTypeFromStored,
    plannedServings,
} from '../../models/meal-plan-values';
import { DiaryPlanComponent } from './diary-plan';

const TODAY = calendarDate('2028-02-29');
const TOMORROW = calendarDate('2028-03-01');
const REMAINING = 750;
const SAVED_RECIPE: PlannedMealEntry = {
    mealId: entityId<'meal'>('logged-recipe'),
    canRemoveFromPlan: true,
    planMealId: entityId<'meal-plan-meal'>('dinner'),
    recipeId: entityId<'recipe'>('fish'),
    date: TODAY,
    revision: 'logged',
    servings: 1.5,
    caloriesPerServing: 510,
    proteinsPerServing: null,
    fatsPerServing: null,
    carbsPerServing: null,
};
const SAVED_PRODUCT: PlannedProductEntry = {
    mealId: entityId<'meal'>('logged-product'),
    canRemoveFromPlan: true,
    planProductId: entityId<'meal-plan-product'>('milk'),
    productId: entityId<'product'>('milk'),
    date: TODAY,
    revision: 'logged',
    unit: MeasurementUnit.ML,
    amount: 150,
    baseAmount: 100,
    caloriesPerBase: 55,
    proteinsPerBase: null,
    fatsPerBase: null,
    carbsPerBase: null,
};
const RECIPE = {
    id: SAVED_RECIPE.planMealId,
    recipeId: SAVED_RECIPE.recipeId,
    recipeServingRevision: 'portion',
    mealType: plannedMealTypeFromStored('Dinner'),
    recipeName: 'Salmon',
    servings: plannedServings(1),
    calories: 510,
};
const PLAN: MealPlan = {
    id: entityId<'meal-plan'>('active'),
    startDate: TODAY,
    name: 'Plan',
    isActive: true,
    isCurated: false,
    dietType: 'Balanced',
    durationDays: planDurationDays(2),
    days: [
        {
            id: entityId<'meal-plan-day'>('first'),
            dayNumber: planDayNumber(1),
            meals: [RECIPE],
            products: [
                {
                    id: SAVED_PRODUCT.planProductId,
                    productId: SAVED_PRODUCT.productId,
                    name: 'Milk',
                    amount: 200,
                    measurementRevision: 0,
                    baseAmount: 100,
                    unit: MeasurementUnit.ML,
                    mealType: plannedMealTypeFromStored('Breakfast'),
                },
            ],
        },
        {
            id: entityId<'meal-plan-day'>('second'),
            dayNumber: planDayNumber(2),
            meals: [{ ...RECIPE, recipeName: 'Trout' }],
        },
    ],
};

type User = { id: string };
type Harness = {
    fixture: ComponentFixture<DiaryPlanComponent>;
    host: HTMLElement;
    user: WritableSignal<User | null>;
    actions: { [K in 'list' | 'create' | 'listProducts' | 'createProduct']: Mock<PlannedMealActions[K]> };
    getActive: Mock<MealPlanService['getActive']>;
    invalidation: NutritionDataInvalidationService;
    recorded: Mock;
    settleAsync: () => Promise<void>;
};

function setup(withDiary = true): Harness {
    const user = signal<User | null>({ id: 'owner' });
    const actions = {
        list: vi.fn<PlannedMealActions['list']>().mockReturnValue(of([])),
        listProducts: vi.fn<PlannedMealActions['listProducts']>().mockReturnValue(of([])),
        create: vi.fn<PlannedMealActions['create']>().mockReturnValue(of(SAVED_RECIPE)),
        createProduct: vi.fn<PlannedMealActions['createProduct']>().mockReturnValue(of(SAVED_PRODUCT)),
    };
    const getActive = vi.fn<MealPlanService['getActive']>().mockReturnValue(of(PLAN));
    const storage = new Map<string, unknown>();
    TestBed.configureTestingModule({
        imports: [DiaryPlanComponent],
        providers: [
            provideTranslateTesting(),
            { provide: UserService, useValue: { user } },
            { provide: MealPlanService, useValue: { getActive } },
            ...(withDiary ? [{ provide: PLANNED_MEAL_ACTIONS, useValue: actions }] : []),
            { provide: RECIPE_LOOKUP, useValue: { getById: (): Observable<null> => of(null) } },
            { provide: FdUiToastService, useValue: { success: vi.fn(), error: vi.fn() } },
            {
                provide: BrowserStorageService,
                useValue: {
                    getJson: (_: string, key: string): unknown => storage.get(key),
                    setJson: (_: string, key: string, value: unknown): void => {
                        storage.set(key, value);
                    },
                    removeItem: (_: string, key: string): void => {
                        storage.delete(key);
                    },
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(DiaryPlanComponent);
    fixture.componentRef.setInput('date', TODAY);
    fixture.componentRef.setInput('remainingCalories', REMAINING);
    const recorded = vi.fn();
    fixture.componentInstance.recorded.subscribe(recorded);
    return {
        fixture,
        host: fixture.nativeElement as HTMLElement,
        user,
        actions,
        getActive,
        recorded,
        invalidation: TestBed.inject(NutritionDataInvalidationService),
        settleAsync: async (): Promise<void> => {
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
        },
    };
}

function button(host: ParentNode, selector: string, index = 0): HTMLButtonElement {
    return requiredItem(host.querySelectorAll<HTMLButtonElement>(`${selector} button`), index);
}

describe('Diary meal plan availability', () => {
    it('does not fetch a plan or access skipped items when diary actions are unavailable', async () => {
        const view = setup(false);
        const facade = view.fixture.debugElement.injector.get(DiaryPlanFacade);
        const read = vi.spyOn(TestBed.inject(BrowserStorageService), 'getJson');
        const remove = vi.spyOn(TestBed.inject(BrowserStorageService), 'removeItem');
        await view.settleAsync();
        expect(facade.caption()).toBe('');
        expect(facade.pending()).toEqual([]);
        facade.restore();
        expect(read).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
        expect(view.getActive).not.toHaveBeenCalled();
    });

    it.each([
        { ...PLAN, days: [] },
        { ...PLAN, durationDays: planDurationDaysFromStored(0) },
    ])('hides entries for a missing or inconsistent scheduled day', async plan => {
        const view = setup();
        view.getActive.mockReturnValue(of(plan));
        await view.settleAsync();
        expect(view.host.textContent.trim()).toBe('');
        expect(view.fixture.debugElement.injector.get(DiaryPlanFacade).caption()).toBe('');
    });

    it('reads only product entries on a recipe-free day', async () => {
        const view = setup();
        view.getActive.mockReturnValue(of({ ...PLAN, days: [{ ...requiredItem(PLAN.days, 0), meals: [] }] }));
        await view.settleAsync();
        expect(view.actions.list).not.toHaveBeenCalled();
        expect(view.actions.listProducts).toHaveBeenCalledExactlyOnceWith(TODAY, undefined);
        expect(view.host.textContent).toContain('Milk');
    });

    it('shows unnamed legacy meals last, after known meal types', async () => {
        const view = setup();
        const legacy = { ...RECIPE, recipeName: null, mealType: plannedMealTypeFromStored('Unknown') };
        view.getActive.mockReturnValue(of({ ...PLAN, days: [{ ...requiredItem(PLAN.days, 0), meals: [legacy] }] }));
        await view.settleAsync();
        const rows = view.host.querySelectorAll('.details');
        expect(requiredItem(rows, 0).textContent).toContain('Milk');
        expect(requiredItem(rows, 1).textContent).toContain('MEAL_PLANS.UI.UNAVAILABLE');
    });
});

describe('Diary meal plan selection', () => {
    it('waits for a profile and skips log reads for inactive schedules and dates outside the plan', async () => {
        const view = setup();
        view.user.set(null);
        await view.settleAsync();
        expect(view.getActive).not.toHaveBeenCalled();
        view.fixture.componentRef.setInput('date', '2028-02-28');
        view.user.set({ id: 'other' });
        await view.settleAsync();
        view.fixture.componentRef.setInput('date', '2028-03-02');
        await view.settleAsync();
        view.getActive.mockReturnValue(of(null));
        view.user.set({ id: 'owner' });
        view.fixture.componentRef.setInput('date', TODAY);
        await view.settleAsync();
        expect(view.host.textContent.trim()).toBe('');
        expect(view.actions.list).not.toHaveBeenCalled();
        expect(view.actions.listProducts).not.toHaveBeenCalled();
    });

    it('keeps an incomplete result inert and ignores a late response for a previous date', async () => {
        const view = setup();
        const old = new Subject<PlannedProductEntry[]>();
        view.actions.listProducts.mockReturnValueOnce(old);
        view.fixture.detectChanges();
        await vi.waitFor(() => {
            view.fixture.detectChanges();
            expect(view.host.querySelector('fd-page-skeleton')).toBeInstanceOf(HTMLElement);
        });
        expect(view.host.querySelector('button')).toBeNull();
        view.fixture.componentRef.setInput('date', TOMORROW);
        await view.settleAsync();
        old.next([]);
        old.complete();
        await view.settleAsync();
        expect(view.host.textContent).toContain('Trout');
        expect(view.host.textContent).not.toContain('Salmon');
        expect(view.actions.listProducts).toHaveBeenCalledTimes(1);
        expect(view.actions.list).toHaveBeenLastCalledWith(TOMORROW, undefined);
    });

    it('retries a failed log read without offering a possible duplicate before both lists resolve', async () => {
        const view = setup();
        view.actions.listProducts.mockReturnValueOnce(throwError(() => new Error('Offline'))).mockReturnValue(of([SAVED_PRODUCT]));
        view.actions.list.mockReturnValue(of([SAVED_RECIPE]));
        await view.settleAsync();
        expect(view.host.querySelector('[role="alert"]')).toBeInstanceOf(HTMLElement);
        expect(view.host.querySelector('.record')).toBeNull();
        button(view.host, 'fd-ui-card').click();
        await view.settleAsync();
        expect(view.actions.listProducts).toHaveBeenCalledTimes(2);
        expect(view.host.textContent.trim()).toBe('');
    });
});

describe('Diary plan forecasts and previews', () => {
    it('shows the exact calorie goal and the projected excess without a negative sign', async () => {
        const view = setup();
        view.fixture.componentRef.setInput('remainingCalories', RECIPE.calories);
        await view.settleAsync();
        expect(view.host.textContent).toContain('MEAL_PLANS.DIARY.GOAL');
        view.fixture.componentRef.setInput('remainingCalories', RECIPE.calories - 1);
        await view.settleAsync();
        expect(view.host.textContent).toContain('MEAL_PLANS.DIARY.OVER');
        expect(view.host.querySelector('.desktop strong')?.textContent).toBe('1 GENERAL.UNITS.KCAL');
    });

    it('ignores a stale skip or preview after sign-out', async () => {
        const view = setup();
        await view.settleAsync();
        const facade = view.fixture.debugElement.injector.get(DiaryPlanFacade);
        const item = requiredItem(facade.pending(), 0);
        const write = vi.spyOn(TestBed.inject(BrowserStorageService), 'setJson');
        view.user.set(null);
        await view.settleAsync();
        facade.skip(item);
        view.fixture.componentInstance['preview'](item);
        expect(write).not.toHaveBeenCalled();
        expect(document.querySelector('fd-plan-product-entry-dialog')).toBeNull();
    });
});

describe('Diary plan actions', () => {
    it('starts with the first meal in the compact layout and resets the disclosure when navigating', async () => {
        const view = setup();
        await view.settleAsync();
        expect(view.host.querySelectorAll('fd-diary-plan-item.folded')).toHaveLength(1);
        button(view.host, '.more').click();
        await view.settleAsync();
        expect(view.host.querySelectorAll('fd-diary-plan-item.folded')).toHaveLength(0);
        view.fixture.componentRef.setInput('date', TOMORROW);
        await view.settleAsync();
        expect(view.host.querySelector('.more')).toBeNull();
        view.fixture.componentRef.setInput('date', TODAY);
        await view.settleAsync();
        expect(view.host.querySelectorAll('fd-diary-plan-item.folded')).toHaveLength(1);
    });

    it('closes an unconfirmed preview when the date changes and keeps the new day untouched', async () => {
        const view = setup();
        await view.settleAsync();
        button(view.host, '.record').click();
        await view.settleAsync();
        expect(document.querySelector('fd-plan-product-entry-dialog')).toBeInstanceOf(HTMLElement);
        view.fixture.componentRef.setInput('date', TOMORROW);
        await view.settleAsync();
        expect(document.querySelector('fd-plan-product-entry-dialog')).toBeNull();
        expect(view.host.textContent).toContain('Trout');
        expect(view.actions.createProduct).not.toHaveBeenCalled();
        expect(view.invalidation.mealsVersion()).toBe(0);
    });

    it('disables visible rows on external refresh and shows a deleted entry again', async () => {
        const view = setup();
        const refresh = new Subject<PlannedMealEntry[]>();
        view.actions.list.mockReturnValueOnce(of([SAVED_RECIPE])).mockReturnValueOnce(refresh);
        await view.settleAsync();
        expect(view.host.textContent).not.toContain('Salmon');
        view.invalidation.reportMealMutation();
        view.fixture.detectChanges();
        expect(view.host.textContent).toContain('Milk');
        expect(button(view.host, '.record').disabled).toBe(true);
        refresh.next([]);
        refresh.complete();
        await view.settleAsync();
        expect(view.host.textContent).toContain('Salmon');
        expect(button(view.host, '.record').disabled).toBe(false);
    });

    it('remembers a skip for only the active profile and date and restores it without changing actual nutrition', async () => {
        const view = setup();
        await view.settleAsync();
        expect(view.host.textContent).toContain('240 GENERAL.UNITS.KCAL');
        button(view.host, '.skip', 1).click();
        await view.settleAsync();
        expect(view.host.textContent).not.toContain('Salmon');
        expect(view.host.textContent).toContain('Milk');
        view.fixture.componentRef.setInput('date', TOMORROW);
        await view.settleAsync();
        expect(view.host.textContent).toContain('Trout');
        view.fixture.componentRef.setInput('date', TODAY);
        view.user.set({ id: 'other' });
        await view.settleAsync();
        expect(view.host.textContent).toContain('Salmon');
        view.user.set({ id: 'owner' });
        await view.settleAsync();
        expect(view.host.textContent).not.toContain('Salmon');
        button(view.host, 'fd-ui-button[icon="undo"]').click();
        await view.settleAsync();
        expect(view.host.textContent).toContain('Salmon');
        expect(view.invalidation.mealsVersion()).toBe(0);
        expect(view.recorded).not.toHaveBeenCalled();
    });
});

describe('Diary plan conflicts', () => {
    it.each(['product', 'recipe'])('refreshes the plan and diary if another device logged the %s', async kind => {
        const view = setup();
        const product = kind === 'product';
        const conflict = throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict, error: { code: 'Meal.Changed' } }));
        view.actions.create.mockReturnValue(conflict);
        view.actions.createProduct.mockReturnValue(conflict);
        await view.settleAsync();
        button(view.host, '.record', product ? 0 : 1).click();
        await view.settleAsync();
        view.actions.list.mockReturnValue(of(product ? [] : [SAVED_RECIPE]));
        view.actions.listProducts.mockReturnValue(of(product ? [SAVED_PRODUCT] : []));
        button(document, '[fdUiDialogFooter]', 1).click();
        await view.settleAsync();
        expect(product ? view.actions.createProduct : view.actions.create).toHaveBeenCalledOnce();
        expect(view.getActive).toHaveBeenCalledTimes(2);
        expect(view.host.textContent).not.toContain(product ? 'Milk' : 'Salmon');
        expect(view.host.textContent).toContain(product ? 'Salmon' : 'Milk');
        expect(view.invalidation.mealsVersion()).toBe(1);
        expect(view.recorded).not.toHaveBeenCalled();
    });

    it('reloads a changed plan without reporting a diary mutation on measurement conflict', async () => {
        const view = setup();
        view.actions.createProduct.mockReturnValue(
            throwError(
                () =>
                    new HttpErrorResponse({
                        status: HttpStatusCode.Conflict,
                        error: { code: 'Product.MeasurementConflict' },
                    }),
            ),
        );
        await view.settleAsync();
        button(view.host, '.record').click();
        await view.settleAsync();
        view.getActive.mockReturnValue(of(null));
        button(document, 'fd-plan-product-entry-dialog [fdUiDialogFooter]', 1).click();
        await view.settleAsync();
        expect(view.getActive).toHaveBeenCalledTimes(2);
        expect(view.host.textContent.trim()).toBe('');
        expect(view.recorded).not.toHaveBeenCalled();
        expect(view.invalidation.mealsVersion()).toBe(0);
    });
});

describe('Diary plan confirmation', () => {
    it('waits for confirmed recipe portions and refreshes the day once after saving', async () => {
        const view = setup();
        await view.settleAsync();
        button(view.host, '.record', 1).click();
        await view.settleAsync();
        expect(view.actions.create).not.toHaveBeenCalled();
        expect(view.recorded).not.toHaveBeenCalled();
        button(document, 'fd-plan-entry-dialog .step', 1).click();
        await view.settleAsync();
        view.actions.list.mockReturnValue(of([SAVED_RECIPE]));
        button(document, 'fd-plan-entry-dialog [fdUiDialogFooter]', 1).click();
        await view.settleAsync();
        expect(view.actions.create).toHaveBeenCalledWith({
            date: TODAY,
            planMealId: RECIPE.id,
            recipeId: RECIPE.recipeId,
            expectedRecipeRevision: 'portion',
            servings: 1.5,
        });
        expect(view.host.textContent).not.toContain('Salmon');
        expect(view.host.textContent).toContain('Milk');
        expect(view.recorded).toHaveBeenCalledTimes(1);
        expect(view.invalidation.mealsVersion()).toBe(1);
    });

    it('preserves the planned product measurement and removes its card after explicit confirmation', async () => {
        const view = setup();
        await view.settleAsync();
        button(view.host, '.record').click();
        await view.settleAsync();
        const input = document.querySelector('fd-plan-product-entry-dialog input');
        assert.instanceOf(input, HTMLInputElement);
        input.value = '150';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await view.settleAsync();
        expect(view.actions.createProduct).not.toHaveBeenCalled();
        view.actions.listProducts.mockReturnValue(of([SAVED_PRODUCT]));
        button(document, 'fd-plan-product-entry-dialog [fdUiDialogFooter]', 1).click();
        await view.settleAsync();
        expect(view.actions.createProduct).toHaveBeenCalledWith({
            date: TODAY,
            planProductId: SAVED_PRODUCT.planProductId,
            productId: SAVED_PRODUCT.productId,
            expectedMeasurementRevision: 0,
            expectedUnit: MeasurementUnit.ML,
            amount: 150,
        });
        expect(view.host.textContent).not.toContain('Milk');
        expect(view.host.textContent).toContain('Salmon');
        expect(view.recorded).toHaveBeenCalledTimes(1);
    });
});
