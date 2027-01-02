import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { APP_SEARCH_DEBOUNCE_MS } from '../../../../config/runtime-ui.tokens';
import { INGREDIENT_PRODUCTS, type IngredientProducts } from '../../../../features/products/contracts/product-lookup';
import { INGREDIENT_RECIPES, type IngredientRecipes } from '../../../../features/recipes/contracts/recipe-lookup';
import type { PageOf } from '../../../models/page-of.data';
import { MeasurementUnit, type Product, ProductVisibility } from '../../../models/product.data';
import { type Recipe, RecipeVisibility } from '../../../models/recipe.data';
import { utcInstant } from '../../../models/semantics/date-value';
import { entityId } from '../../../models/semantics/entity-id';
import { type ItemPickerQuery, ItemPickerSearchService } from './item-picker-search.service';

const BARCODE = '0012345678905';
const DELAY = 250;
const PAGE_SIZE = 10;
const QUERY: ItemPickerQuery = { tab: 'all', search: '', favorites: false };
const PRODUCT: Product = {
    id: entityId<'product'>('shared'),
    name: 'Milk',
    barcode: BARCODE,
    baseAmount: 100,
    baseUnit: MeasurementUnit.ML,
    defaultPortionAmount: 200,
    caloriesPerBase: 60,
    carbsPerBase: 5,
    proteinsPerBase: 3,
    fatsPerBase: 3,
    fiberPerBase: 0,
    alcoholPerBase: 0,
    usageCount: 1,
    qualityScore: 80,
    qualityGrade: 'green',
    isOwnedByCurrentUser: true,
    visibility: ProductVisibility.Private,
    createdAt: new Date('2026-01-01'),
};
const RECIPE: Recipe = {
    id: entityId<'recipe'>('shared'),
    servingRevision: 'v2',
    name: 'Pudding',
    servings: 2,
    steps: [],
    usageCount: 1,
    visibility: RecipeVisibility.Public,
    isOwnedByCurrentUser: false,
    isNutritionAutoCalculated: true,
    createdAt: utcInstant('2026-01-01T00:00:00Z'),
};

function page<T>(data: T[], current = 1, totalPages = 1): PageOf<T> {
    return { data, page: current, totalPages, limit: PAGE_SIZE, totalItems: data.length };
}

const products = vi.fn<IngredientProducts>();
const recipes = vi.fn<IngredientRecipes>();
let search: ItemPickerSearchService;
beforeEach(() => {
    products.mockReset().mockReturnValue(of({ allProducts: page([PRODUCT]), recentItems: [] }));
    recipes.mockReset().mockReturnValue(of({ allRecipes: page([RECIPE]), recentItems: [] }));
    TestBed.configureTestingModule({
        providers: [
            ItemPickerSearchService,
            { provide: APP_SEARCH_DEBOUNCE_MS, useValue: DELAY },
            { provide: INGREDIENT_PRODUCTS, useValue: products },
            { provide: INGREDIENT_RECIPES, useValue: recipes },
        ],
    });
    search = TestBed.inject(ItemPickerSearchService);
});
afterEach(() => {
    vi.useRealTimers();
});

describe('ItemPickerSearchService results', () => {
    it('deduplicates the recent prefix by type and never lists the recipe being edited', () => {
        const edited = { ...RECIPE, id: entityId<'recipe'>('edited') };
        const other = { ...PRODUCT, id: entityId<'product'>('other') };
        products.mockReturnValue(of({ allProducts: page([other, PRODUCT]), recentItems: [PRODUCT] }));
        recipes.mockReturnValue(of({ allRecipes: page([edited, RECIPE]), recentItems: [RECIPE, edited] }));
        search.load({ ...QUERY, excludedRecipeId: edited.id });
        expect(recipes).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ excludedRecipeId: edited.id }));
        expect(search.entries().map(item => item.key)).toEqual(['product:shared', 'recipe:shared', 'product:other']);
        expect(search.recentCount()).toBe(2);
        expect(search.hasMore()).toBe(false);
    });

    it('retains a leading zero in barcode searches, forwarding filters only to the requested catalog', () => {
        const productFilters = { caloriesTo: PRODUCT.caloriesPerBase, hasImage: false };
        search.load({ ...QUERY, tab: 'products', search: `  ${BARCODE} `, favorites: true, onlyMine: true, productFilters });
        expect(products).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                page: 1,
                includePublic: false,
                favoritesOnly: true,
                filters: { ...productFilters, search: BARCODE },
            }),
        );
        expect(recipes).not.toHaveBeenCalled();
        const recipeFilters = { category: 'dessert', caloriesFrom: PRODUCT.caloriesPerBase };
        search.load({ ...QUERY, tab: 'recipes', search: ' Pud ', favorites: true, recipeFilters });
        expect(recipes).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                page: 1,
                includePublic: true,
                scope: 'favorites',
                filters: { ...recipeFilters, search: 'Pud' },
            }),
        );
        expect(products).toHaveBeenCalledTimes(1);
        expect(search.entries()).toEqual([{ type: 'Recipe', recipe: RECIPE, key: 'recipe:shared' }]);
    });
});
describe('ItemPickerSearchService request lifecycle', () => {
    it('retries a failed append without dropping rows or requesting the exhausted catalog again', () => {
        const second = { ...RECIPE, id: entityId<'recipe'>('other') };
        recipes
            .mockReturnValueOnce(of({ allRecipes: page([RECIPE], 1, 2), recentItems: [RECIPE] }))
            .mockReturnValueOnce(throwError(() => new Error('offline')))
            .mockReturnValueOnce(of({ allRecipes: page([second], 2, 2), recentItems: [] }));
        search.load(QUERY);
        const first = search.entries();
        expect(search.hasMore()).toBe(true);
        search.loadMore();
        expect(search.error()).toBe(true);
        expect(search.entries()).toBe(first);
        search.retry();
        expect(search.error()).toBe(false);
        search.retry();
        expect(search.entries().map(item => item.key)).toEqual(['recipe:shared', 'product:shared', 'recipe:other']);
        expect(search.recentCount()).toBe(1);
        expect(search.hasMore()).toBe(false);
        search.loadMore();
        expect(products).toHaveBeenCalledTimes(1);
        expect(recipes.mock.calls.map(([query]) => query.page)).toEqual([1, 2, 2]);
    });

    it('cancels both in-flight requests and pending keystrokes before publishing new results', () => {
        vi.useFakeTimers();
        const pendingProducts = new Subject<never>();
        const pendingRecipes = new Subject<never>();
        products.mockReturnValueOnce(pendingProducts);
        recipes.mockReturnValueOnce(pendingRecipes);
        search.load(QUERY);
        expect(pendingProducts.observed).toBe(true);
        expect(pendingRecipes.observed).toBe(true);
        search.load({ ...QUERY, search: 'mi' }, true);
        expect(pendingProducts.observed).toBe(false);
        expect(pendingRecipes.observed).toBe(false);
        search.load({ ...QUERY, search: 'milk' }, true);
        expect(search.loading()).toBe(true);
        vi.advanceTimersByTime(DELAY);
        expect(search.loading()).toBe(false);
        expect(search.entries().map(item => item.key)).toEqual(['product:shared', 'recipe:shared']);
        expect(products.mock.calls.map(([query]) => query.filters.search)).toEqual([undefined, 'milk']);
        search.load({ ...QUERY, search: 'pudding' }, true);
        search.pause();
        vi.advanceTimersByTime(DELAY);
        expect(search.loading()).toBe(false);
        expect(recipes).toHaveBeenCalledTimes(2);
    });
});
