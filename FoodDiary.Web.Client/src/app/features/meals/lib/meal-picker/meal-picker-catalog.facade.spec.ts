import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, type Mock, type Mocked, vi } from 'vitest';

import { APP_SEARCH_DEBOUNCE_MS } from '../../../../config/runtime-ui.tokens';
import type { PageOf } from '../../../../shared/models/page-of.data';
import { MeasurementUnit, type Product, ProductVisibility } from '../../../../shared/models/product.data';
import { type Recipe, RecipeVisibility } from '../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { ProductAddDialogComponent } from '../../../products/contracts/product-add-dialog';
import {
    EXTERNAL_BARCODE_LOOKUP,
    type ExternalBarcodeLookup,
    type OpenFoodFactsProduct,
    PRODUCT_PICKER,
    type ProductPicker,
} from '../../../products/contracts/product-lookup';
import { RECIPE_PICKER, type RecipePicker } from '../../../recipes/contracts/recipe-lookup';
import { MealPickerCatalogFacade, productPickerEntry } from './meal-picker-catalog.facade';
import { MealPickerSelectionFacade, pickerItem } from './meal-picker-selection.facade';

const BARCODE = '0012345678905';
const DELAY = 300;
const LIMIT = 10;
const PRODUCT: Product = {
    id: entityId<'product'>('milk'),
    measurementRevision: 2,
    name: 'Milk',
    barcode: BARCODE,
    baseAmount: 100,
    baseUnit: MeasurementUnit.ML,
    defaultPortionAmount: 200,
    lastPortionAmount: 140,
    preferredPortionAmount: 180,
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
    id: entityId<'recipe'>('pudding'),
    servingRevision: 'abc',
    name: 'Milk pudding',
    servings: 2,
    steps: [],
    usageCount: 1,
    visibility: RecipeVisibility.Public,
    isOwnedByCurrentUser: false,
    isNutritionAutoCalculated: true,
    createdAt: utcInstant('2026-01-01T00:00:00Z'),
};
const secondProduct: Product = { ...PRODUCT, id: entityId<'product'>('milk2'), isOwnedByCurrentUser: false };
const externalProduct: OpenFoodFactsProduct = { barcode: BARCODE, name: 'Local dairy milk' };

describe('Manual meal composition', () => {
    it('sums portions without rounding each row and restores the previous portion on undo', () => {
        const selection = new MealPickerSelectionFacade();
        const milk = productPickerEntry(PRODUCT);
        selection.set(milk);
        const calories = (milk.amount * PRODUCT.caloriesPerBase) / PRODUCT.baseAmount;
        expect(selection.totals().calories).toBe(calories);
        expect(selection.acceptScan(milk)).toBe(true);
        expect(selection.items()).toHaveLength(1);
        expect(selection.totals().calories).toBe(calories * 2);
        selection.undoScan();
        expect(selection.items()).toEqual([milk]);
        expect(selection.undo()).toBeNull();
        selection.undoScan();
        selection.set({ ...milk, amount: 0 });
        expect(selection.items()).toEqual([milk]);
        expect(selection.acceptScan({ ...milk, amount: Number.NaN })).toBe(false);
        expect(selection.items()).toEqual([milk]);
    });

    it('combines recipes in servings with products, and keeps missing nutrients unknown', () => {
        const selection = new MealPickerSelectionFacade();
        const dish = { key: 'recipe', product: null, recipe: { ...RECIPE, totalCalories: 200 }, amount: 1 };
        selection.set(dish);
        selection.acceptScan(productPickerEntry({ ...PRODUCT, unknownNutrients: ['carbsPerBase'] }));
        expect(selection.totals()).toMatchObject({ calories: 208, carbs: null });
        selection.undoScan();
        expect(selection.items().map(pickerItem)).toEqual([expect.objectContaining({ recipe: dish.recipe, amount: 1 })]);
        expect(selection.totals().calories).toBe(dish.recipe.totalCalories / dish.recipe.servings);
    });
});

function page<T>(data: T[], current = 1, totalPages = 1): PageOf<T> {
    return { data, page: current, limit: LIMIT, totalPages, totalItems: totalPages === 1 ? data.length : LIMIT + 1 };
}

const setup = (): {
    catalog: MealPickerCatalogFacade;
    products: Mocked<ProductPicker>;
    recipes: Mocked<RecipePicker>;
    external: Mock<ExternalBarcodeLookup>;
    open: Mock;
} => {
    const products = {
        recentPortions: vi.fn<ProductPicker['recentPortions']>().mockReturnValue(of([PRODUCT])),
        favorites: vi.fn<ProductPicker['favorites']>().mockReturnValue(of(page([PRODUCT]))),
        products: vi.fn<ProductPicker['products']>().mockReturnValue(of(page([PRODUCT]))),
        byBarcode: vi.fn<ProductPicker['byBarcode']>().mockReturnValue(of(page([]))),
    };
    const recipes = {
        scoped: vi.fn<RecipePicker['scoped']>().mockReturnValue(of(page([RECIPE]))),
        recipes: vi.fn<RecipePicker['recipes']>().mockReturnValue(of(page([RECIPE]))),
    };
    const external = vi.fn<ExternalBarcodeLookup>().mockReturnValue(of(null));
    const open = vi.fn().mockReturnValue({ afterClosed: () => of(null), close: vi.fn() });
    TestBed.configureTestingModule({
        providers: [
            MealPickerCatalogFacade,
            { provide: PRODUCT_PICKER, useValue: products },
            { provide: RECIPE_PICKER, useValue: recipes },
            { provide: EXTERNAL_BARCODE_LOOKUP, useValue: external },
            { provide: APP_SEARCH_DEBOUNCE_MS, useValue: DELAY },
            { provide: FdUiDialogService, useValue: { open } },
            { provide: TranslateService, useValue: { instant: (key: string): string => key } },
        ],
    });
    return { catalog: TestBed.inject(MealPickerCatalogFacade), products, recipes, external, open };
};

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});
afterEach(() => {
    vi.useRealTimers();
});

describe('MealPickerCatalogFacade tabs and portions', () => {
    it('ignores invalid codes and stale retry and load-more actions on a finished page', () => {
        const { catalog, products, recipes } = setup();
        catalog.start();
        const previous = catalog.entries();
        catalog.lookupBarcode('not a code');
        catalog.retry();
        catalog.loadMore();
        expect(catalog.entries()).toBe(previous);
        expect(catalog.barcodeStatus()).toBe('idle');
        expect(products.byBarcode).not.toHaveBeenCalled();
        expect(products.recentPortions).toHaveBeenCalledOnce();
        expect(recipes.scoped).toHaveBeenCalledOnce();
    });

    it('uses revision-aware keys, valid preferred and last quantities, then the default', () => {
        const { catalog, products, recipes } = setup();
        expect(catalog.barcodeCount()).toBe(0);
        catalog.start();
        catalog.setSearch('');
        catalog.clearBarcode();
        expect(catalog.entries()).toEqual([
            { key: 'product-milk-v2', product: PRODUCT, recipe: null, amount: PRODUCT.preferredPortionAmount },
            { key: 'recipe-pudding-vabc', product: null, recipe: RECIPE, amount: 1 },
        ]);
        expect(productPickerEntry({ ...PRODUCT, preferredPortionAmount: 0 }).amount).toBe(PRODUCT.lastPortionAmount);
        expect(productPickerEntry({ ...PRODUCT, preferredPortionAmount: null, lastPortionAmount: NaN }).amount).toBe(
            PRODUCT.defaultPortionAmount,
        );
        catalog.selectTab('favorites');
        expect(products.favorites).toHaveBeenCalledExactlyOnceWith(1, LIMIT);
        expect(recipes.scoped).toHaveBeenLastCalledWith('favorites', 1, LIMIT);
        expect(catalog.entries()).toHaveLength(2);
        catalog.selectTab('recent');
        expect(products.recentPortions).toHaveBeenCalledOnce();
        expect(recipes.scoped).toHaveBeenCalledTimes(2);
    });

    it('retains paged tabs when switching sources and does not fetch an inactive source', () => {
        const { catalog, products, recipes } = setup();
        products.products.mockReturnValueOnce(of(page([PRODUCT], 1, 2))).mockReturnValueOnce(of(page([secondProduct], 2, 2)));
        catalog.selectTab('products');
        catalog.loadMore();
        const entries = catalog.entries();
        expect(entries).toHaveLength(2);
        expect(recipes.recipes).not.toHaveBeenCalled();
        catalog.selectTab('recipes');
        expect(catalog.entries()).toMatchObject([{ recipe: RECIPE }]);
        catalog.selectTab('products');
        expect(catalog.entries()).toBe(entries);
        expect(products.products).toHaveBeenCalledTimes(2);
        expect(catalog.hasMore()).toBe(false);
    });

    it('preserves previously loaded rows when one page fails and retries only the unfinished source', () => {
        const { catalog, products, recipes } = setup();
        recipes.scoped
            .mockReturnValueOnce(of(page([RECIPE], 1, 2)))
            .mockReturnValueOnce(throwError(() => new Error('Offline')))
            .mockReturnValueOnce(of(page([{ ...RECIPE, id: entityId<'recipe'>('second') }], 2, 2)));
        catalog.start();
        const first = catalog.entries();
        catalog.loadMore();
        expect(catalog.entries()).toBe(first);
        expect(catalog.error()).toBe(true);
        catalog.retry();
        expect(catalog.error()).toBe(false);
        expect(catalog.entries()).toHaveLength(first.length + 1);
        expect(catalog.hasMore()).toBe(false);
        expect(products.recentPortions).toHaveBeenCalledOnce();
        expect(recipes.scoped).toHaveBeenLastCalledWith('recent', 2, LIMIT);
    });
});

describe('MealPickerCatalogFacade search and camera lifecycle', () => {
    it('debounces favorites search, restores its accumulated results after scan, and preserves the selected tab', () => {
        const { catalog, products, recipes, external } = setup();
        catalog.selectTab('favorites');
        const preferredServings = 1.5;
        recipes.scoped.mockReturnValueOnce(of(page([{ ...RECIPE, preferredServings }])));
        products.favorites.mockReturnValueOnce(of(page([PRODUCT], 1, 2))).mockReturnValueOnce(of(page([secondProduct], 2, 2)));
        catalog.setSearch('mi');
        catalog.setSearch(' milk ');
        expect(products.products).not.toHaveBeenCalled();
        vi.advanceTimersByTime(DELAY);
        expect(recipes.scoped).toHaveBeenLastCalledWith('favorites', 1, LIMIT, 'milk');
        expect(products.favorites).toHaveBeenLastCalledWith(1, LIMIT, 'milk');
        expect(external).not.toHaveBeenCalled();
        catalog.loadMore();
        const entries = catalog.entries();
        expect(entries[1]?.amount).toBe(preferredServings);
        expect(products.favorites).toHaveBeenLastCalledWith(2, LIMIT, 'milk');
        expect(entries.map(item => item.key)).toEqual(['product-milk-v2', 'recipe-pudding-vabc', 'product-milk2-v2']);
        catalog.lookupBarcode(BARCODE);
        expect(catalog.entries()).toEqual([]);
        catalog.clearBarcode();
        expect(catalog.entries()).toBe(entries);
        expect(catalog.tab()).toBe('favorites');
        expect(catalog.search()).toBe(' milk ');
        expect(products.products).not.toHaveBeenCalled();
        expect(recipes.recipes).not.toHaveBeenCalled();
    });

    it('never reuses global search rows or performs external lookups for a favorite search', () => {
        const { catalog, products, recipes, external } = setup();
        catalog.setSearch('milk');
        vi.advanceTimersByTime(DELAY);
        expect(catalog.entries()).toHaveLength(2);
        catalog.selectTab('favorites');
        products.favorites.mockReturnValue(of(page([])));
        recipes.scoped.mockReturnValue(of(page([])));
        catalog.setSearch('milk');
        vi.advanceTimersByTime(DELAY);
        expect(catalog.entries()).toEqual([]);
        catalog.setSearch(BARCODE);
        vi.advanceTimersByTime(DELAY);
        expect(products.favorites).toHaveBeenLastCalledWith(1, LIMIT, BARCODE);
        expect(products.byBarcode).not.toHaveBeenCalled();
        expect(external).not.toHaveBeenCalled();
        catalog.selectTab('recent');
        catalog.setSearch('milk');
        vi.advanceTimersByTime(DELAY);
        expect(catalog.entries()).toHaveLength(2);
    });
});

describe('Meal picker camera lifecycle', () => {
    it('cancels pending reads on camera open or new input and resumes a previously unsettled query', () => {
        const { catalog, products, recipes, external } = setup();
        const pending = new Subject<PageOf<Product>>();
        products.products.mockReturnValueOnce(pending);
        catalog.setSearch('milk');
        vi.advanceTimersByTime(DELAY);
        expect(pending.observed).toBe(true);
        catalog.pause();
        expect(pending.observed).toBe(false);
        catalog.start();
        expect(catalog.entries()).toHaveLength(2);
        const late = new Subject<OpenFoodFactsProduct | null>();
        external.mockReturnValueOnce(late);
        catalog.lookupBarcode(BARCODE);
        expect(late.observed).toBe(true);
        catalog.setSearch('new');
        expect(late.observed).toBe(false);
        catalog.pause();
        vi.advanceTimersByTime(DELAY);
        expect(recipes.recipes).toHaveBeenCalledTimes(2);
    });

    it('routes a typed code to exact lookup without searching names and clears it back to the previous tab', () => {
        const { catalog, products, recipes } = setup();
        catalog.start();
        const previous = catalog.entries();
        catalog.setSearch(BARCODE);
        expect(catalog.barcodeStatus()).toBe('loading');
        vi.advanceTimersByTime(DELAY);
        expect(products.byBarcode).toHaveBeenCalledExactlyOnceWith(BARCODE, 1, LIMIT);
        expect(products.products).not.toHaveBeenCalled();
        expect(recipes.recipes).not.toHaveBeenCalled();
        catalog.clearBarcode();
        expect(catalog.search()).toBe('');
        expect(catalog.entries()).toBe(previous);
        expect(catalog.barcodeStatus()).toBe('idle');
    });
});

describe('MealPickerCatalogFacade exact barcode lookup', () => {
    it('keeps multiple candidates in server order, including additional pages, without querying an external provider', () => {
        const { catalog, products, external } = setup();
        products.byBarcode.mockReturnValueOnce(of(page([PRODUCT], 1, 2))).mockReturnValueOnce(of(page([secondProduct], 2, 2)));
        catalog.lookupBarcode(BARCODE);
        expect(catalog.barcodeStatus()).toBe('local');
        expect(catalog.barcodeCount()).toBeGreaterThan(1);
        expect(catalog.hasMore()).toBe(true);
        catalog.loadMore();
        expect(catalog.entries().map(row => row.product)).toEqual([PRODUCT, secondProduct]);
        expect(products.byBarcode).toHaveBeenLastCalledWith(BARCODE, 2, LIMIT);
        expect(external).not.toHaveBeenCalled();
    });

    it('never auto-selects a mismatched local product or calls the provider after a failed local read', () => {
        const { catalog, products, external } = setup();
        products.byBarcode
            .mockReturnValueOnce(of(page([{ ...PRODUCT, barcode: '99999999' }])))
            .mockReturnValueOnce(throwError(() => new Error('Offline')))
            .mockReturnValueOnce(of(page([PRODUCT])));
        catalog.lookupBarcode(BARCODE);
        expect(catalog.barcodeStatus()).toBe('error');
        expect(catalog.entries()).toEqual([]);
        catalog.retry();
        expect(catalog.barcodeStatus()).toBe('error');
        catalog.retry();
        expect(catalog.barcodeStatus()).toBe('local');
        expect(catalog.barcodeCount()).toBe(1);
        expect(external).not.toHaveBeenCalled();
    });

    it('rejects a different external barcode without offering the unrelated item for import', () => {
        const { catalog, external } = setup();
        external.mockReturnValueOnce(of({ ...externalProduct, barcode: '99999999' }));
        catalog.lookupBarcode(BARCODE);
        expect(catalog.barcodeStatus()).toBe('error');
        expect(catalog.externalProduct()).toBeNull();
        expect(catalog.entries()).toEqual([]);
    });

    it('distinguishes network failure from no external match and passes the code to manual creation', async () => {
        const { catalog, external, open } = setup();
        external.mockReturnValueOnce(throwError(() => new Error('Offline')));
        catalog.lookupBarcode(BARCODE);
        expect(catalog.barcodeStatus()).toBe('error');
        catalog.retry();
        expect(catalog.barcodeStatus()).toBe('not-found');
        await expect(firstValueFrom(catalog.createProduct())).resolves.toBeNull();
        expect(open).toHaveBeenCalledWith(
            ProductAddDialogComponent,
            expect.objectContaining({
                data: { initialBarcode: BARCODE, offProduct: null, skipBarcodeLookup: true },
            }),
        );
        expect(external).toHaveBeenCalledTimes(2);
    });

    it('passes the external snapshot to the product editor after an empty local result', async () => {
        const { catalog, products, external, open } = setup();
        const local = new Subject<PageOf<Product>>();
        products.byBarcode.mockReturnValueOnce(local);
        external.mockReturnValueOnce(of(externalProduct));
        open.mockReturnValueOnce({ afterClosed: () => of(PRODUCT), close: vi.fn() });
        catalog.lookupBarcode(BARCODE);
        expect(external).not.toHaveBeenCalled();
        local.next(page([]));
        local.complete();
        expect(catalog.barcodeStatus()).toBe('external');
        await expect(firstValueFrom(catalog.createProduct())).resolves.toBe(PRODUCT);
        expect(open).toHaveBeenCalledWith(
            ProductAddDialogComponent,
            expect.objectContaining({
                data: { initialBarcode: BARCODE, offProduct: externalProduct, skipBarcodeLookup: true },
            }),
        );
        expect(external).toHaveBeenCalledExactlyOnceWith(BARCODE);
    });
});
