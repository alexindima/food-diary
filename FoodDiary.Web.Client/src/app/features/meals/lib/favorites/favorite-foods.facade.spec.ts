import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { UserService } from '../../../../shared/api/user.service';
import type { PageOf } from '../../../../shared/models/page-of.data';
import { type FavoriteProduct, MeasurementUnit, type Product, ProductVisibility } from '../../../../shared/models/product.data';
import { type FavoriteRecipe, type Recipe, RecipeVisibility } from '../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { PRODUCT_LOOKUP } from '../../../products/contracts/product-lookup';
import { RECIPE_LOOKUP } from '../../../recipes/contracts/recipe-lookup';
import { DAILY_NUTRITION } from '../../../statistics/contracts/daily-nutrition';
import { FavoriteMealService } from '../../api/favorite-meal.service';
import { FAVORITE_PRODUCTS, FAVORITE_RECIPES } from '../../contracts/favorite-foods';
import { MealListFacade } from '../list/meal-list.facade';
import { type QuickMealItem, QuickMealService, quickProductKey } from '../quick/quick-meal.service';
import { FavoriteFoodsFacade } from './favorite-foods.facade';
import { freshProductPortion, freshRecipePortion, portionChoice, portionEditor, portionRow } from './favorite-portions';

const createdAtUtc = utcInstant('2026-10-20T12:00:00Z');
const yogurt: FavoriteProduct = {
    productName: 'Yogurt',
    id: entityId<'favorite-product'>('yogurt-star'),
    productId: entityId<'product'>('yogurt'),
    createdAtUtc,
    hasPreferredPortion: true,
    measurementRevision: 1,
    baseAmount: 100,
    baseUnit: 'G',
    preferredPortionAmount: 150,
    defaultPortionAmount: 100,
    caloriesPerBase: 74,
    proteinsPerBase: 9,
    carbsPerBase: 5,
    fatsPerBase: 2,
    fiberPerBase: 0,
    alcoholPerBase: 0,
    qualityGrade: 'yellow',
    qualityScore: 50,
    isOwnedByCurrentUser: true,
};
const cereal: FavoriteRecipe = {
    recipeId: entityId<'recipe'>('granola'),
    recipeName: 'Granola',
    createdAtUtc,
    id: entityId<'favorite-recipe'>('granola-star'),
    servings: 2,
    preferredServings: 0.5,
    cookedWeightGrams: 80,
    ingredientCount: 2,
    servingRevision: 'recipe-v1',
    totalCalories: 336,
    totalProteins: 5,
    totalFats: 8,
    totalCarbs: 25,
    totalFiber: 5,
};
const product: Product = {
    ...yogurt,
    id: yogurt.productId,
    name: yogurt.productName,
    favoriteProductId: yogurt.id,
    baseAmount: 100,
    baseUnit: MeasurementUnit.G,
    visibility: ProductVisibility.Private,
    createdAt: new Date(createdAtUtc),
    usageCount: 1,
};
const recipe: Recipe = {
    ...cereal,
    id: cereal.recipeId,
    name: cereal.recipeName,
    favoriteRecipeId: cereal.id,
    createdAt: createdAtUtc,
    usageCount: 1,
    visibility: RecipeVisibility.Private,
    isNutritionAutoCalculated: true,
    isOwnedByCurrentUser: true,
    steps: [],
};
const first: QuickMealItem = { type: 'product', product, key: quickProductKey(product), amount: 100 };
function page<T>(data: T[], number = 1): PageOf<T> {
    return { data, page: number, limit: 10, totalItems: data.length, totalPages: 1 };
}

type Mock = ReturnType<typeof vi.fn>;
type FavoritesFixture = {
    facade: FavoriteFoodsFacade;
    draft: { details: WritableSignal<{ date: string; time: string }>; applyFavoritePortions: Mock };
    products: { page: Mock; restore: Mock };
    recipes: { save: Mock };
    lookupRecipe: Mock;
    lookupProduct: Mock;
};

function setup(): FavoritesFixture {
    const details = { date: '2026-10-20', time: '09:00' };
    const draft = {
        items: signal([first]),
        details: signal(details),
        hasItems: signal(true),
        isSaving: signal(false),
        captureDraftSession: vi.fn(() => signal(true)),
        createDefaultDetails: vi.fn(() => details),
        applyFavoritePortions: vi.fn(() => true),
    };
    const products = {
        page: vi.fn(() => of(page([yogurt]))),
        remove: vi.fn(() => of(undefined)),
        restore: vi.fn(() => of(yogurt)),
        save: vi.fn(() => of(yogurt)),
    };
    const recipes = { page: vi.fn(() => of(page([cereal]))), save: vi.fn(() => of(cereal)) };
    const lookupRecipe = vi.fn(() => of(recipe));
    const lookupProduct = vi.fn(() => of(product));
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            FavoriteFoodsFacade,
            { provide: AuthService, useValue: { isAuthenticated: (): boolean => false } },
            { provide: UserService, useValue: { user: (): null => null } },
            { provide: FD_UI_DIALOG_DATA, useValue: { tab: 'products' } },
            { provide: MealListFacade, useValue: {} },
            { provide: FavoriteMealService, useValue: { getPage: vi.fn(() => of(page([]))) } },
            { provide: QuickMealService, useValue: draft },
            { provide: PRODUCT_LOOKUP, useValue: lookupProduct },
            { provide: RECIPE_LOOKUP, useValue: { getById: lookupRecipe } },
            { provide: FAVORITE_RECIPES, useValue: recipes },
            { provide: FAVORITE_PRODUCTS, useValue: products },
            { provide: DAILY_NUTRITION, useValue: vi.fn() },
        ],
    });
    const facade = TestBed.inject(FavoriteFoodsFacade);
    return { facade, draft, products, recipes, lookupRecipe, lookupProduct };
}

describe('Favorite portions', () => {
    it('previews the complete draft, keeps selection across tabs and applies one batch in display order', () => {
        const { facade, draft } = setup();
        facade.change(yogurt, { selected: true });
        facade.tab.set('recipes');
        facade.change(cereal, { selected: true });
        const addedCalories = 269;
        const replacedCalories = 195;
        expect(facade.totals().calories).toBe(addedCalories);
        facade.change(yogurt, { replace: true });
        expect(facade.totals().calories).toBe(replacedCalories);
        const done = vi.fn();
        facade.apply(done);
        expect(draft.applyFavoritePortions).toHaveBeenCalledExactlyOnceWith(
            [first],
            [expect.objectContaining({ type: 'product', amount: 150 }), expect.objectContaining({ type: 'recipe', amount: 0.5 })],
            expect.anything(),
        );
        expect(done).toHaveBeenCalledOnce();
    });
    it('uses only known cooked weights for gram entry and preserves missing macros', () => {
        const row = portionRow(portionChoice(cereal), []);
        const halfServing = 20;
        const serving = halfServing * 2;
        expect(row.grams).toBe(halfServing);
        expect(portionEditor(row, true)).toMatchObject({
            ratio: serving,
            presets: [halfServing, serving, serving + halfServing],
        });
        expect(portionRow(portionChoice({ ...cereal, cookedWeightGrams: null }), []).ratio).toBeNull();
        const { facade } = setup();
        facade.change({ ...cereal, unknownNutrients: ['proteinsPerBase'] }, { selected: true });
        expect(facade.totals()).toMatchObject({ proteins: null, calories: 158 });
        expect(facade.remaining()).toBeNull();
    });
    it('rejects stale food measurements and recipes, without committing valid siblings', () => {
        expect(freshProductPortion(yogurt, first.amount, { ...product, measurementRevision: 2 })).toBeNull();
        expect(freshRecipePortion(cereal, 1, { ...recipe, cookedWeightGrams: 120 })).toBeNull();
        expect(portionRow(portionChoice({ ...yogurt, measurementRevision: 2 }), [first]).stale).toBe(true);
        const { facade, draft, lookupRecipe } = setup();
        lookupRecipe.mockReturnValueOnce(of({ ...recipe, servingRevision: 'new' }));
        facade.change(yogurt, { selected: true });
        facade.change(cereal, { selected: true });
        facade.apply(vi.fn());
        expect(draft.applyFavoritePortions).not.toHaveBeenCalled();
        expect(facade.selected().map(row => row.food.id)).toEqual([yogurt.id]);
        expect(facade.error()).toBe('FAVORITE_FOODS.CHANGED');
    });
});

describe('Favorite mutations', () => {
    it('preserves the previous favorite on a failed save, supports reset and never changes the draft early', () => {
        const { facade, draft, recipes } = setup();
        const row = portionRow({ ...portionChoice(cereal), amount: 1, selected: true }, []);
        recipes.save.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.save(row);
        expect(facade.error()).not.toBe('');
        facade.save(row, true);
        expect(recipes.save).toHaveBeenLastCalledWith(cereal, null);
        expect(draft.applyFavoritePortions).not.toHaveBeenCalled();
    });
    it('refills after removal, clamps the last page and keeps undo across tab changes', async () => {
        const { facade, products } = setup();
        products.page.mockReturnValueOnce(of({ ...page([yogurt], 2), totalItems: 11, totalPages: 2 }));
        facade.page.set(2);
        TestBed.tick();
        await vi.waitFor(() => {
            expect(facade.list()?.page).toBe(2);
        });
        products.page.mockReturnValueOnce(of({ ...page<FavoriteProduct>([], 2), totalItems: 10 }));
        facade.remove(yogurt);
        TestBed.tick();
        await vi.waitFor(() => {
            expect(facade.list()?.page).toBe(1);
        });
        expect(products.page).toHaveBeenLastCalledWith(1, facade.size, '');
        facade.tab.set('recipes');
        const undo = facade.removed()[0];
        if (undo === undefined) {
            throw new Error('No undo');
        }
        facade.undo(undo);
        expect(products.restore).toHaveBeenCalledWith(yogurt);
        expect(facade.removed()).toEqual([]);
    });
    it('blocks double commit and skips the write if the date changes while refreshing', () => {
        const { facade, draft, lookupProduct } = setup();
        const pending = new Subject<Product>();
        lookupProduct.mockReturnValueOnce(pending);
        facade.change(yogurt, { selected: true });
        facade.apply(vi.fn());
        facade.apply(vi.fn());
        expect(lookupProduct).toHaveBeenCalledOnce();
        draft.details.set({ date: '2026-10-21', time: '09:00' });
        pending.next(product);
        pending.complete();
        expect(draft.applyFavoritePortions).not.toHaveBeenCalled();
        expect(facade.error()).toBe('FAVORITE_FOODS.DRAFT_CHANGED');
    });
});
