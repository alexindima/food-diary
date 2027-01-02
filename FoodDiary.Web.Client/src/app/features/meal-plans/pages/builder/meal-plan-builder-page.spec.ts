import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { FdUiDialogService, FdUiToastService } from 'fd-ui-kit';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, type MockInstance, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { SessionEventsService } from '../../../../shared/auth/session-events.service';
import { MeasurementUnit, type Product, ProductVisibility } from '../../../../shared/models/product.data';
import { type Recipe, RecipeVisibility } from '../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { NUTRITION_GOAL_LOOKUP } from '../../../goals/contracts/nutrition-goal-lookup';
import { MealPlanService } from '../../api/meal-plan.service';
import type { PlanBuilderFacade } from '../../lib/builder/plan-builder.facade';
import {
    addFood,
    addPlanSelection,
    buildDraft,
    copyDay,
    type DraftItem,
    itemNutrition,
    MAX_AMOUNT,
    MAX_PRODUCTS,
    MEAL_SLOTS,
    totals,
} from '../../lib/builder/plan-draft';
import { MealPlanBuilderPageComponent } from './meal-plan-builder-page';

const PICKER_TEST_TIMEOUT_MS = 20_000;
const CALORIE_TARGET = 2000;
const ORIGINAL_BREAKFAST = 380;
const WHOLE_GLASS_BREAKFAST = 460;
const OATS_ONLY = 300;
const milk: Product = {
    id: entityId<'product'>('milk'),
    name: 'Milk',
    measurementRevision: 4,
    baseUnit: MeasurementUnit.ML,
    baseAmount: 250,
    defaultPortionAmount: 125,
    caloriesPerBase: 160,
    proteinsPerBase: 8,
    fatsPerBase: 6,
    carbsPerBase: 12,
    fiberPerBase: 0,
    alcoholPerBase: 0,
    usageCount: 0,
    visibility: ProductVisibility.Private,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    isOwnedByCurrentUser: true,
    qualityScore: 80,
    qualityGrade: 'green',
};
const oats: Recipe = {
    id: entityId<'recipe'>('oats'),
    name: 'Oats',
    servings: 2,
    totalCalories: 600,
    totalProteins: 12,
    totalFats: 10,
    totalCarbs: 70,
    isNutritionAutoCalculated: true,
    steps: [],
    visibility: RecipeVisibility.Private,
    createdAt: utcInstant('2026-01-01T00:00:00Z'),
    isOwnedByCurrentUser: true,
    usageCount: 0,
};
const product = { type: 'Product', product: milk } as const;
const recipe = { type: 'Recipe', recipe: oats } as const;
const productRow: DraftItem = { day: 1, mealType: 'Breakfast', food: product, amount: 125 };
const recipeRow: DraftItem = { day: 1, mealType: 'Breakfast', food: recipe, amount: 1 };

describe('Meal plan builder data', () => {
    it('rejects the entire selection when any product conflicts or servings are invalid', () => {
        const rows = [productRow, recipeRow];
        const newFood = { ...product, product: { ...milk, id: entityId<'product'>('tea') }, amount: milk.baseAmount };
        expect(
            addPlanSelection(
                rows,
                { day: 1, mealType: 'Breakfast', initialTab: 'Product' },
                {
                    type: 'Multiple',
                    items: [newFood, { ...product, amount: milk.baseAmount }],
                },
            ),
        ).toBe(rows);
        expect(addPlanSelection(rows, { day: 1, mealType: 'Breakfast', initialTab: 'Recipe' }, newFood)).toBe(rows);
        expect(addPlanSelection(rows, { day: 1, mealType: 'Lunch', initialTab: 'Recipe' }, { ...recipe, amount: 1.25 })).toBe(rows);
        expect(addPlanSelection(rows, { day: 1, mealType: 'Lunch', initialTab: 'Product' }, { ...product, amount: MAX_AMOUNT + 1 })).toBe(
            rows,
        );
    });

    it('falls back to the base amount and original measurement revision for a legacy product', () => {
        const legacy = { ...milk, defaultPortionAmount: 0, measurementRevision: undefined };
        const rows = addFood([], 1, 'Breakfast', { type: 'Product', product: legacy });
        expect(buildDraft('Week', rows)?.products).toMatchObject([{ amount: milk.baseAmount, expectedRevision: 0 }]);
        expect(itemNutrition({ ...productRow, amount: null })).toEqual({ calories: null, proteins: null, fats: null, carbs: null });
    });

    it('uses the product base and recipe serving count independently, retaining unknown nutrients', () => {
        expect(totals([itemNutrition(productRow), itemNutrition(recipeRow)])).toEqual({ calories: 380, proteins: 10, fats: 8, carbs: 41 });
        const partial = itemNutrition({
            ...productRow,
            food: { type: 'Product', product: { ...milk, unknownNutrients: ['fatsPerBase'] } },
        });
        expect(totals([partial, itemNutrition(recipeRow)])).toEqual({ calories: 380, proteins: 10, fats: null, carbs: 41 });
        expect(totals([]).calories).toBeNull();
    });

    it('keeps a product beside a replaced recipe, ignores duplicates and never overwrites populated days', () => {
        const rows = [productRow, recipeRow];
        expect(addFood(rows, 1, 'Breakfast', product)).toBe(rows);
        expect(copyDay(rows, 2, 1)).toBe(rows);
        const replacement = addFood(rows, 1, 'Breakfast', { type: 'Recipe', recipe: { ...oats, id: entityId<'recipe'>('eggs') } });
        expect(buildDraft('  Week  ', replacement)).toEqual({
            name: 'Week',
            products: [{ day: 1, mealType: 'Breakfast', productId: 'milk', amount: 125, expectedUnit: 'ML', expectedRevision: 4 }],
            meals: [{ day: 1, mealType: 'Breakfast', recipeId: 'eggs', servings: 1 }],
        });
    });

    it('accepts fractional product quantities and rejects invalid amounts on every day', () => {
        expect(buildDraft('Week', [])).toBeNull();
        expect(buildDraft('Week', [{ ...productRow, amount: 1.25 }])?.products).toMatchObject([{ amount: 1.25 }]);
        expect(buildDraft('Week', [{ ...recipeRow, amount: 1.25 }])).toBeNull();
        for (const amount of [null, Number.NaN, -1, 0, MAX_AMOUNT + 1]) {
            expect(buildDraft('Week', [recipeRow, { ...productRow, day: 7, amount }])).toBeNull();
        }
        const full = Array.from({ length: MAX_PRODUCTS }, (_, n) => ({
            ...productRow,
            food: { ...product, product: { ...milk, id: entityId<'product'>(String(n)) } },
        }));
        expect(addFood(full, 1, 'Breakfast', product)).toBe(full);
    });
});

function setup(unavailableGoals = false): {
    fixture: ComponentFixture<MealPlanBuilderPageComponent>;
    vm: PlanBuilderFacade;
    api: { previewPersonal: Mock; createPersonal: Mock };
    navigate: MockInstance<Router['navigate']>;
    open: Mock;
    error: Mock;
} {
    const error = vi.fn();
    const plan = {
        id: 'saved',
        name: 'Week',
        days: [
            {
                dayNumber: 1,
                meals: [{ id: 'a', mealType: 'Breakfast', recipeName: 'Oats', servings: 1, calories: 300 }],
                products: [{ id: 'b', mealType: 'Breakfast', name: 'Milk', amount: 250, unit: 'ML', calories: 160 }],
            },
        ],
    };
    const api = {
        previewPersonal: vi.fn().mockReturnValue(of({ plan, revision: 'revision-1', ingredients: [] })),
        createPersonal: vi.fn().mockReturnValue(of(plan)),
    };
    const open = vi
        .fn()
        .mockReturnValueOnce({ afterClosed: () => of(product) })
        .mockReturnValueOnce({ afterClosed: () => of(recipe) });
    TestBed.configureTestingModule({
        providers: [
            provideRouter([]),
            provideTranslateTesting(),
            { provide: MealPlanService, useValue: api },
            { provide: FdUiDialogService, useValue: { open } },
            { provide: FdUiToastService, useValue: { error } },
            {
                provide: NUTRITION_GOAL_LOOKUP,
                useValue: vi.fn(() =>
                    unavailableGoals ? throwError(() => new Error('offline')) : of({ dailyCalorieTarget: CALORIE_TARGET }),
                ),
            },
        ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(MealPlanBuilderPageComponent);
    fixture.detectChanges();
    const vm = fixture.componentInstance['vm'];
    vm.nameField().value.set('Week');
    return { fixture, vm, api, navigate, open, error };
}

describe('Meal plan builder safeguards', () => {
    it(
        'allows a recipe-only preview after a failed goal lookup and returns through the draft to the catalogue',
        async () => {
            const { fixture, vm, api, open, navigate } = setup(true);
            expect(vm.goal()).toBeNull();
            vm.review();
            vm.confirm();
            vm.copy(2);
            expect(vm.day()).toBe(1);
            expect(api.previewPersonal).not.toHaveBeenCalled();
            expect(api.createPersonal).not.toHaveBeenCalled();
            open.mockReset().mockReturnValue({ afterClosed: () => of(recipe) });
            await vm.pickAsync('Breakfast', 'Recipe');
            const day = { dayNumber: 1, meals: [{ id: 'a', mealType: 'Breakfast', recipeName: 'Oats', servings: 1 }] };
            api.previewPersonal.mockReturnValue(of({ plan: { days: [day] }, ingredients: [], revision: 'v1' }));
            vm.review();
            fixture.detectChanges();
            expect((fixture.nativeElement as HTMLElement).querySelector('fd-builder-preview')?.textContent).toContain('Oats');
            await vm.pickAsync('Lunch', 'Recipe');
            expect(open).toHaveBeenCalledOnce();
            vm.back();
            expect(vm.plan.preview()).toBeNull();
            expect(vm.draft()?.meals).toHaveLength(1);
            expect(navigate).not.toHaveBeenCalled();
            vm.back();
            expect(navigate).toHaveBeenCalledWith(['/meal-plans'], { queryParams: { catalog: '1' } });
        },
        PICKER_TEST_TIMEOUT_MS,
    );
});

describe('Meal plan builder selection', () => {
    it('keeps chosen quantities and exposes only constraints from the active slot before picking again', async () => {
        const { vm, open } = setup();
        const tea = { ...milk, id: entityId<'product'>('tea') };
        const items = [
            { ...product, amount: milk.baseAmount },
            { ...product, product: tea, amount: milk.defaultPortionAmount },
        ];
        open.mockReset()
            .mockReturnValueOnce({ afterClosed: () => of({ type: 'Multiple', items }) })
            .mockReturnValueOnce({ afterClosed: () => of({ ...recipe, amount: 2 }) })
            .mockReturnValue({ afterClosed: () => of(null) });
        await vm.pickAsync('Lunch', 'Product');
        await vm.pickAsync('Lunch', 'Recipe');
        expect(vm.draft()?.products).toMatchObject([
            { productId: milk.id, amount: milk.baseAmount, expectedUnit: MeasurementUnit.ML, expectedRevision: milk.measurementRevision },
            { productId: tea.id, amount: milk.defaultPortionAmount },
        ]);
        expect(vm.draft()?.meals).toMatchObject([{ recipeId: oats.id, servings: 2 }]);
        await vm.pickAsync('Lunch', 'Product');
        expect(open.mock.lastCall?.[1]).toMatchObject({
            data: {
                plan: true,
                multiple: true,
                blockedProductIds: [milk.id, tea.id],
                maxItems: MAX_PRODUCTS - items.length,
                maxAmount: MAX_AMOUNT,
            },
        });
        await vm.pickAsync('Lunch', 'Recipe');
        expect(open.mock.lastCall?.[1]).toMatchObject({ data: { plan: true, occupiedRecipe: { id: oats.id, name: oats.name } } });
        await vm.pickAsync('Dinner', 'Product');
        expect(open.mock.lastCall?.[1]).toMatchObject({ data: { blockedProductIds: [], maxItems: MAX_PRODUCTS } });
    });

    it('does not reopen a full product slot and leaves its recipe available', async () => {
        const { vm, open, error } = setup();
        const items = Array.from({ length: MAX_PRODUCTS }, (_, n) => ({
            ...product,
            product: { ...milk, id: entityId<'product'>(String(n)) },
            amount: milk.baseAmount,
        }));
        open.mockReset()
            .mockReturnValueOnce({ afterClosed: () => of({ type: 'Multiple', items }) })
            .mockReturnValueOnce({ afterClosed: () => of(recipe) });
        await vm.pickAsync('Lunch', 'Product');
        await vm.pickAsync('Lunch', 'Product');
        expect(open).toHaveBeenCalledOnce();
        expect(error).toHaveBeenCalledExactlyOnceWith('MEAL_PLANS.BUILDER.PRODUCT_LIMIT');
        await vm.pickAsync('Lunch', 'Recipe');
        expect(vm.draft()?.meals).toHaveLength(1);
        expect(vm.draft()?.products).toHaveLength(MAX_PRODUCTS);
    });

    it('retains a single recipe and reports only duplicate products', async () => {
        const { vm, open, error } = setup();
        await vm.pickAsync('Lunch', 'Product');
        await vm.pickAsync('Lunch', 'Recipe');
        open.mockReturnValueOnce({ afterClosed: () => of(recipe) }).mockReturnValueOnce({ afterClosed: () => of(product) });
        await vm.pickAsync('Lunch', 'Recipe');
        expect(error).not.toHaveBeenCalled();
        await vm.pickAsync('Lunch', 'Product');
        expect(error).toHaveBeenCalledExactlyOnceWith('MEAL_PLANS.BUILDER.DUPLICATE');
        expect(vm.draft()?.meals).toHaveLength(1);
        expect(vm.draft()?.products).toHaveLength(1);
    });
});

describe('Meal plan builder picker lifecycle', () => {
    it('clears the draft and dismisses a pending picker when the session ends', async () => {
        const { vm, open } = setup();
        await vm.pickAsync('Breakfast', 'Product');
        const result = new Subject<typeof recipe>();
        const close = vi.fn(() => {
            result.complete();
        });
        open.mockReset().mockReturnValue({ afterClosed: () => result, close });
        await vm.pickAsync('Dinner', 'Recipe');
        await vm.pickAsync('Lunch', 'Recipe');
        expect(open).toHaveBeenCalledOnce();
        TestBed.inject(SessionEventsService).notifySessionEnded();
        expect(close).toHaveBeenCalledOnce();
        expect(vm.draft()).toBeNull();
        expect(vm.nameField().value()).toBe('');
        expect(vm.busy()).toBe(false);
    });

    it('abandons lazy picker loading on sign-out and never opens a stale dialog', async () => {
        const { vm, open } = setup();
        const pending = vm.pickAsync('Lunch', 'Product');
        TestBed.inject(SessionEventsService).notifySessionEnded();
        await pending;
        expect(open).not.toHaveBeenCalled();
        expect(vm.busy()).toBe(false);
    });

    it('allows retry after a picker failure and leaves the draft untouched on cancellation', async () => {
        const { vm, open, error } = setup();
        open.mockReset()
            .mockImplementationOnce(() => {
                throw new Error('dialog unavailable');
            })
            .mockReturnValue({ afterClosed: () => of(null) });
        await vm.pickAsync('Breakfast', 'Product');
        expect(error).toHaveBeenCalledExactlyOnceWith('MEAL_PLANS.RECIPE_STATUS.LOAD_FAILED');
        await vm.pickAsync('Breakfast', 'Product');
        expect(open).toHaveBeenCalledTimes(2);
        expect(vm.busy()).toBe(false);
        expect(vm.draft()).toBeNull();
    });
});

describe('MealPlanBuilderPageComponent', () => {
    it(
        'picks both sources, edits and copies independently, reviews the server result and saves only on confirmation',
        async () => {
            const { fixture, vm, api, navigate, open } = setup();
            const host = fixture.nativeElement as HTMLElement;
            expect(host.querySelectorAll('fd-builder-slot')).toHaveLength(MEAL_SLOTS.length);
            expect(vm.draft()).toBeNull();
            await vm.pickAsync('Breakfast', 'Product');
            await vm.pickAsync('Breakfast', 'Recipe');
            fixture.detectChanges();
            expect(open).toHaveBeenCalledTimes(2);
            expect(vm.nutrition().calories).toBe(ORIGINAL_BREAKFAST);
            expect(vm.goal()).toBe(CALORIE_TARGET);
            const input = requiredItem(host.querySelectorAll<HTMLInputElement>('fd-builder-slot input[type=number]'), 0);
            input.value = '250';
            input.dispatchEvent(new Event('input'));
            fixture.detectChanges();
            expect(vm.nutrition().calories).toBe(WHOLE_GLASS_BREAKFAST);
            vm.copy(2);
            expect(vm.day()).toBe(2);
            expect(vm.nutrition().calories).toBe(WHOLE_GLASS_BREAKFAST);
            fixture.detectChanges();
            const copyInput = requiredItem(host.querySelectorAll<HTMLInputElement>('fd-builder-slot input[type=number]'), 0);
            copyInput.value = '125';
            copyInput.dispatchEvent(new Event('input'));
            fixture.detectChanges();
            expect(vm.nutrition().calories).toBe(ORIGINAL_BREAKFAST);
            vm.remove(2);
            expect(vm.nutrition().calories).toBe(OATS_ONLY);
            vm.remove(2);
            vm.day.set(1);
            expect(vm.nutrition().calories).toBe(WHOLE_GLASS_BREAKFAST);
            const draft = vm.draft();
            vm.review();
            fixture.detectChanges();
            expect(api.previewPersonal).toHaveBeenCalledExactlyOnceWith(draft);
            expect(api.createPersonal).not.toHaveBeenCalled();
            expect(host.querySelector('fd-builder-preview')?.textContent).toContain('Milk');
            vm.confirm();
            fixture.detectChanges();
            expect(api.createPersonal).toHaveBeenCalledExactlyOnceWith(draft, 'revision-1', expect.any(String));
            expect(navigate).toHaveBeenCalledWith(['/meal-plans', 'saved'], { replaceUrl: true });
        },
        PICKER_TEST_TIMEOUT_MS,
    );

    it('keeps the draft and the original operation on a lost create response for the same reviewed version', async () => {
        const { vm, api } = setup();
        await vm.pickAsync('Breakfast', 'Product');
        api.createPersonal.mockReturnValueOnce(throwError(() => new Error('Connection lost')));
        vm.review();
        vm.confirm();
        expect(vm.plan.failed()).toBe(true);
        expect(vm.draft()?.products).toHaveLength(1);
        vm.review();
        vm.confirm();
        expect(api.createPersonal).toHaveBeenCalledTimes(2);
        expect(requiredItem(api.createPersonal.mock.calls, 0)).toEqual(requiredItem(api.createPersonal.mock.calls, 1));
    });
});
