import { forkJoin, map, type Observable, of, switchMap } from 'rxjs';

import type { PageOf } from '../../../../shared/models/page-of.data';
import type { Product } from '../../../../shared/models/product.data';
import type { Recipe } from '../../../../shared/models/recipe.data';
import { isConsumedQuantity } from '../../../../shared/models/semantics/meal-quantity';
import type { ExternalBarcodeLookup, OpenFoodFactsProduct, ProductPicker } from '../../../products/contracts/product-lookup';
import type { RecipePicker } from '../../../recipes/contracts/recipe-lookup';
import { resolveQuickProductAmount } from '../quick/quick-meal.config';
import { quickProductKey, quickRecipeKey } from '../quick/quick-meal.service';

const PAGE_SIZE = 10;
const RECENT_PORTIONS_LIMIT = 20;

export type MealPickerTab = 'recent' | 'favorites' | 'products' | 'recipes';
export type MealPickerEntry = { key: string; amount: number } & ({ product: Product; recipe: null } | { recipe: Recipe; product: null });

export type PickerQuery = { tab: MealPickerTab; search: string; barcode: string | null };
export type PickerPage = {
    entries: MealPickerEntry[];
    nextProducts: number | null;
    nextRecipes: number | null;
    barcodeCount: number;
    externalProduct: OpenFoodFactsProduct | null;
};

export function productPickerEntry(product: Product): MealPickerEntry {
    return { key: quickProductKey(product), product, recipe: null, amount: resolveQuickProductAmount(product) };
}

function recipePickerEntry(recipe: Recipe): MealPickerEntry {
    return {
        key: quickRecipeKey(recipe),
        recipe,
        product: null,
        amount: isConsumedQuantity(recipe.preferredServings) ? recipe.preferredServings : 1,
    };
}

function appendPage(previous: MealPickerEntry[], products: Product[], recipes: Recipe[]): MealPickerEntry[] {
    // Show both kinds on the first screen. Keep earlier rows in place when appending.
    const entries = new Map(previous.map(entry => [entry.key, entry]));
    for (let index = 0; index < Math.max(products.length, recipes.length); index++) {
        const product = products[index];
        const recipe = recipes[index];
        if (product !== undefined) {
            const entry = productPickerEntry(product);
            entries.set(entry.key, entry);
        }
        if (recipe !== undefined) {
            const entry = recipePickerEntry(recipe);
            entries.set(entry.key, entry);
        }
    }
    return [...entries.values()];
}

function nextPage<T>(result: PageOf<T> | null): number | null {
    return result !== null && result.page < result.totalPages ? result.page + 1 : null;
}

function readProducts(source: ProductPicker, query: PickerQuery, page: number | null): Observable<PageOf<Product> | null> {
    if (page === null) {
        return of(null);
    }
    if (query.search.length > 0) {
        return query.tab === 'favorites' ? source.favorites(page, PAGE_SIZE, query.search) : source.products(page, PAGE_SIZE, query.search);
    }
    switch (query.tab) {
        case 'favorites': {
            return source.favorites(page, PAGE_SIZE);
        }
        case 'products': {
            return source.products(page, PAGE_SIZE);
        }
        case 'recipes': {
            return of(null);
        }
        case 'recent': {
            return source
                .recentPortions(RECENT_PORTIONS_LIMIT)
                .pipe(map(data => ({ data, page, limit: RECENT_PORTIONS_LIMIT, totalPages: 1, totalItems: data.length })));
        }
    }
}

function readRecipes(source: RecipePicker, query: PickerQuery, page: number | null): Observable<PageOf<Recipe> | null> {
    if (page === null) {
        return of(null);
    }
    if (query.search.length > 0) {
        return query.tab === 'favorites'
            ? source.scoped('favorites', page, PAGE_SIZE, query.search)
            : source.recipes(page, PAGE_SIZE, query.search);
    }
    switch (query.tab) {
        case 'recent':
        case 'favorites': {
            return source.scoped(query.tab, page, PAGE_SIZE);
        }
        case 'recipes': {
            return source.recipes(page, PAGE_SIZE);
        }
        case 'products': {
            return of(null);
        }
    }
}

export function readPickerPage(
    products: ProductPicker,
    recipes: RecipePicker,
    query: PickerQuery,
    previous: PickerPage | null,
): Observable<PickerPage> {
    return forkJoin({
        items: readProducts(products, query, previous === null ? 1 : previous.nextProducts),
        dishes: readRecipes(recipes, query, previous === null ? 1 : previous.nextRecipes),
    }).pipe(
        map(({ items, dishes }) => ({
            entries: appendPage(previous?.entries ?? [], items?.data ?? [], dishes?.data ?? []),
            nextProducts: nextPage(items),
            nextRecipes: nextPage(dishes),
            barcodeCount: 0,
            externalProduct: null,
        })),
    );
}

export function readBarcodePage(
    products: ProductPicker,
    external: ExternalBarcodeLookup,
    barcode: string,
    previous: PickerPage | null,
): Observable<PickerPage> {
    return products.byBarcode(barcode, previous?.nextProducts ?? 1, PAGE_SIZE).pipe(
        switchMap(result => {
            // A server ignoring the barcode filter must never turn an unrelated row into an automatic selection.
            if (result.data.some(product => product.barcode !== barcode) || (result.totalItems > 0 && result.data.length === 0)) {
                throw new Error('Unexpected barcode response');
            }
            const page: PickerPage = {
                entries: appendPage(previous?.entries ?? [], result.data, []),
                nextProducts: nextPage(result),
                nextRecipes: null,
                barcodeCount: result.totalItems,
                externalProduct: null,
            };
            if (previous !== null || result.data.length > 0) {
                return of(page);
            }
            return external(barcode).pipe(
                map(product => {
                    if (product !== null && product.barcode !== barcode) {
                        throw new Error('Unexpected external barcode response');
                    }
                    return { ...page, externalProduct: product };
                }),
            );
        }),
    );
}
