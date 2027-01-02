import { HttpContext } from '@angular/common/http';
import { ApplicationRef, createEnvironmentInjector, EnvironmentInjector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { convertToParamMap } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { APP_SEARCH_DEBOUNCE_MS } from '../../../../config/runtime-ui.tokens';
import { NavigationService } from '../../../../services/navigation.service';
import type { PageOf } from '../../../../shared/models/page-of.data';
import {
    type FavoriteProduct,
    MeasurementUnit,
    type Product,
    type ProductOverview,
    ProductType,
    ProductVisibility,
} from '../../../../shared/models/product.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { QuickMealService } from '../../../meals/contracts/quick-meal';
import { FavoriteProductService } from '../../api/favorite-product.service';
import { OpenFoodFactsService } from '../../api/open-food-facts.service';
import { ProductService } from '../../api/product.service';
import { ProductDetailActionResult } from '../../components/detail/product-detail-lib/product-detail.types';
import {
    PRODUCT_LIST_FAVORITE_LIMIT,
    PRODUCT_LIST_OFF_SEARCH_LIMIT,
    PRODUCT_LIST_PAGE_SIZE,
    PRODUCT_LIST_RECENT_LIMIT,
} from '../../components/list/product-list.config';
import type { ProductListFiltersDialogResult } from '../../components/list/product-list-filters-dialog/product-list-filters-dialog.types';
import type { ProductFavoritesPickerData } from '../../dialogs/product-favorites-picker/product-favorites-picker';
import type { OpenFoodFactsProduct } from '../../models/open-food-facts.data';
import { ProductFavoriteChangesService } from '../favorites/product-favorite-changes.service';
import { OpenFoodFactsSearchFacade } from './open-food-facts-search.facade';
import { ProductListFacade } from './product-list.facade';
import { readProductListQuery } from './product-list-query';
import { PRODUCT_LIST_QUERY_STATE } from './product-list-query-state';

const ZERO_DEBOUNCE_MS = 0;
const PRODUCT_CALORIES = 120;
const PRODUCT_PROTEINS = 12;
const PRODUCT_FATS = 4;
const PRODUCT_CARBS = 8;
const QUALITY_SCORE_GREEN = 80;
const DEFAULT_PORTION_AMOUNT = 100;

let facade: ProductListFacade;
let productService: {
    queryOverview: ReturnType<typeof vi.fn>;
    query: ReturnType<typeof vi.fn>;
    getById: ReturnType<typeof vi.fn>;
    deleteById: ReturnType<typeof vi.fn>;
};
let favoriteProductService: {
    getPage: ReturnType<typeof vi.fn>;
    add: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
};
let openFoodFactsService: { search: ReturnType<typeof vi.fn> };
let quickMealService: { addProductWithUndo: ReturnType<typeof vi.fn> };
let navigationService: {
    navigateToProductAddAsync: ReturnType<typeof vi.fn>;
    navigateToProductEditAsync: ReturnType<typeof vi.fn>;
};
let dialogService: { open: ReturnType<typeof vi.fn> };
let toastService: { error: ReturnType<typeof vi.fn> };
let translateService: {
    instant: ReturnType<typeof vi.fn>;
    onLangChange: Subject<{ lang: string }>;
    getCurrentLang: () => string;
};
let isMobile: ReturnType<typeof signal<boolean>>;

beforeEach(() => {
    productService = {
        queryOverview: vi.fn(),
        query: vi.fn(),
        getById: vi.fn(),
        deleteById: vi.fn(),
    };
    favoriteProductService = {
        getPage: vi.fn().mockReturnValue(of({ data: [], totalItems: 1 })),
        add: vi.fn(),
        update: vi.fn(),
        remove: vi.fn(),
    };
    openFoodFactsService = {
        search: vi.fn(),
    };
    quickMealService = {
        addProductWithUndo: vi.fn().mockReturnValue(true),
    };
    navigationService = {
        navigateToProductAddAsync: vi.fn().mockResolvedValue(true),
        navigateToProductEditAsync: vi.fn().mockResolvedValue(true),
    };
    dialogService = {
        open: vi.fn().mockReturnValue({ afterClosed: () => of(undefined), close: vi.fn() }),
    };
    toastService = {
        error: vi.fn(),
    };
    translateService = {
        instant: vi.fn((key: string) => key),
        onLangChange: new Subject<{ lang: string }>(),
        getCurrentLang: (): string => 'en',
    };
    isMobile = signal(false);

    productService.queryOverview.mockReturnValue(
        of({
            recentItems: [createProduct({ id: entityId<'product'>('recent-product'), name: 'Recent product' })],
            allProducts: createPage([
                createProduct({ id: entityId<'product'>('recent-product'), name: 'Recent product' }),
                createProduct({ id: entityId<'product'>('all-product'), name: 'All product' }),
            ]),
            favoriteItems: [createFavoriteProduct()],
            favoriteTotalCount: 1,
        }),
    );
    productService.query.mockReturnValue(
        of(createPage([createProduct({ id: entityId<'product'>('query-product'), name: 'Query product' })])),
    );
    productService.getById.mockReturnValue(of(createProduct()));
    productService.deleteById.mockReturnValue(of(void 0));
    favoriteProductService.add.mockReturnValue(of(createFavoriteProduct()));
    favoriteProductService.remove.mockReturnValue(of(null));
    openFoodFactsService.search.mockReturnValue(of([createOpenFoodFactsProduct()]));
    dialogService.open.mockReturnValue({ afterClosed: () => of(null) });

    TestBed.configureTestingModule({
        providers: [
            OpenFoodFactsSearchFacade,
            ProductListFacade,
            { provide: ProductService, useValue: productService },
            { provide: FavoriteProductService, useValue: favoriteProductService },
            { provide: OpenFoodFactsService, useValue: openFoodFactsService },
            { provide: QuickMealService, useValue: quickMealService },
            { provide: NavigationService, useValue: navigationService },
            { provide: FdUiDialogService, useValue: dialogService },
            { provide: FdUiToastService, useValue: toastService },
            { provide: TranslateService, useValue: translateService },
            { provide: ViewportService, useValue: { isMobile } },
            { provide: APP_SEARCH_DEBOUNCE_MS, useValue: ZERO_DEBOUNCE_MS },
        ],
    });

    facade = TestBed.inject(ProductListFacade);
    TestBed.tick();
});

describe('ProductListFacade overview', () => {
    it('applies catalog results without replacing the newer favorite total', () => {
        const overview = new Subject<ProductOverview>();
        productService.queryOverview.mockReturnValueOnce(overview);
        facade.retryLoad();
        TestBed.tick();

        const favorite = createFavoriteProduct();
        favoriteProductService.getPage.mockReturnValueOnce(of({ totalItems: 2 }));
        facade.loadFavorites();
        const product = createProduct({ name: 'Updated product' });
        overview.next({ recentItems: [product], favoriteItems: [favorite], favoriteTotalCount: 1, allProducts: createPage([product]) });
        overview.complete();

        expect(facade.productData.items()).toEqual([product]);
        expect(facade.favorites()).toEqual([favorite]);
        expect(facade.favoriteTotalCount()).toBe(2);
    });

    it('keeps the updated favorite total if an in-flight overview fails after a favorite is added', () => {
        const overview = new Subject<ProductOverview>();
        productService.queryOverview.mockReturnValueOnce(overview);
        facade.retryLoad();
        TestBed.tick();
        expect(overview.observed).toBe(true);

        const previous = facade.favoriteTotalCount();
        favoriteProductService.getPage.mockReturnValueOnce(of({ totalItems: previous + 1 }));
        facade.onProductFavoriteToggle(createProduct({ isFavorite: false, favoriteProductId: null }));
        expect(facade.favoriteTotalCount()).toBe(previous + 1);
        overview.error(new Error('Catalog unavailable'));

        expect(facade.errorKey()).toBe('ERRORS.LOAD_FAILED_TITLE');
        expect(facade.favoriteTotalCount()).toBe(previous + 1);
    });

    it('loads recent shortcuts without removing products from the catalog page', () => {
        expect(productService.queryOverview).toHaveBeenCalledWith(
            {
                page: 1,
                limit: PRODUCT_LIST_PAGE_SIZE,
                includePublic: true,
                recentLimit: PRODUCT_LIST_RECENT_LIMIT,
                favoriteLimit: PRODUCT_LIST_FAVORITE_LIMIT,
            },
            expect.any(HttpContext),
        );
        expect(facade.recentProducts().map(product => product.id)).toEqual(['recent-product']);
        expect(facade.allProductItems().map(item => item.product.id)).toEqual(['recent-product', 'all-product']);
        expect(facade.favorites()).toEqual([createFavoriteProduct()]);
        expect(facade.favoriteTotalCount()).toBe(1);
        expect(facade.errorKey()).toBeNull();
    });

    it('sets error state when overview loading fails', () => {
        productService.queryOverview.mockReturnValueOnce(throwError(() => new Error('Load failed')));

        facade.retryLoad();
        TestBed.tick();

        expect(facade.productData.items()).toEqual([]);
        expect(facade.recentProducts()).toEqual([]);
        expect(facade.favorites()).toEqual([]);
        expect(facade.favoriteTotalCount()).toBe(0);
        expect(facade.errorKey()).toBe('ERRORS.LOAD_FAILED_TITLE');
    });
});

describe('ProductListFacade product details', () => {
    it('updates the list and recent rows as soon as the detail change succeeds, without duplicate reads on close', async () => {
        dialogService.open.mockReturnValue({
            afterClosed: () => of(new ProductDetailActionResult('product-1', 'FavoriteChanged')),
        });
        const loadFavoritesSpy = vi.spyOn(facade, 'loadFavorites');
        const reloadSpy = vi.spyOn(facade, 'reloadCurrentPage');
        const changed = {
            ...requiredItem(facade.recentProducts(), 0),
            isFavorite: true,
            favoriteProductId: createFavoriteProduct().id,
            preferredPortionAmount: 75,
        };
        TestBed.inject(ProductFavoriteChangesService).report(changed, false);
        expect(requiredItem(facade.recentProducts(), 0)).toMatchObject(changed);
        expect(requiredItem(facade.productData.items(), 0)).toMatchObject(changed);
        expect(facade.favoriteTotalCount()).toBe(2);
        await facade.handleProductDetailsAsync(createProduct());
        expect(loadFavoritesSpy).not.toHaveBeenCalled();
        expect(reloadSpy).not.toHaveBeenCalled();
    });

    it('refreshes favorites-only membership but preserves the count for portion-only edits', () => {
        const reload = vi.spyOn(facade, 'reloadCurrentPage');
        facade.favoritesOnly.set(true);
        const product = createProduct({ isFavorite: true, favoriteProductId: createFavoriteProduct().id, preferredPortionAmount: 150 });
        TestBed.inject(ProductFavoriteChangesService).report(product, true);
        expect(facade.favoriteTotalCount()).toBe(1);
        expect(reload).not.toHaveBeenCalled();
        TestBed.inject(ProductFavoriteChangesService).report(
            { ...product, isFavorite: false, favoriteProductId: null, preferredPortionAmount: null },
            true,
        );
        expect(facade.favoriteTotalCount()).toBe(0);
        expect(reload).toHaveBeenCalledOnce();
    });

    it('opens a prefilled add page for copies and leaves the original product alone', async () => {
        const source = createProduct({ name: 'Full product' });
        dialogService.open.mockReturnValue({ afterClosed: () => of(new ProductDetailActionResult(source.id, 'Duplicate', false, source)) });
        await expect(facade.handleProductDetailsAsync(createProduct())).resolves.toBe(false);
        expect(navigationService.navigateToProductAddAsync).toHaveBeenCalledExactlyOnceWith({ state: { copyFrom: source } });
        expect(navigationService.navigateToProductEditAsync).not.toHaveBeenCalled();
    });

    it('navigates to edit and does not report deletion for edit actions', async () => {
        dialogService.open.mockReturnValue({ afterClosed: () => of(new ProductDetailActionResult('product-1', 'Edit')) });

        await expect(facade.handleProductDetailsAsync(createProduct())).resolves.toBe(false);

        expect(navigationService.navigateToProductEditAsync).toHaveBeenCalledWith('product-1');
    });

    it('reports the UI scroll signal after the catalog refresh finishes for an owned product deletion', async () => {
        dialogService.open.mockReturnValue({ afterClosed: () => of(new ProductDetailActionResult('product-1', 'Delete')) });
        const refresh = new Subject<ProductOverview>();
        productService.queryOverview.mockReturnValueOnce(refresh);
        const completed = vi.fn();
        const deletion = facade.handleProductDetailsAsync(createProduct()).then(completed);

        await vi.waitFor(() => {
            expect(refresh.observed).toBe(true);
        });
        expect(productService.deleteById).toHaveBeenCalledWith('product-1');
        expect(completed).not.toHaveBeenCalled();
        expect(facade.productData.isLoading()).toBe(true);

        refresh.next({ allProducts: createPage([]), recentItems: [], favoriteItems: [], favoriteTotalCount: 0 });
        await deletion;

        expect(completed).toHaveBeenCalledExactlyOnceWith(true);
        expect(facade.productData.items()).toEqual([]);
        expect(facade.productData.isLoading()).toBe(false);
    });

    it('does not delete products that are not owned by the current user', async () => {
        dialogService.open.mockReturnValue({ afterClosed: () => of(new ProductDetailActionResult('product-1', 'Delete')) });

        await expect(facade.handleProductDetailsAsync(createProduct({ isOwnedByCurrentUser: false }))).resolves.toBe(false);

        expect(productService.deleteById).not.toHaveBeenCalled();
    });

    it('clears loading and reports an error when deletion fails', async () => {
        dialogService.open.mockReturnValue({ afterClosed: () => of(new ProductDetailActionResult('product-1', 'Delete')) });
        productService.deleteById.mockReturnValueOnce(throwError(() => new Error('Delete failed')));

        await expect(facade.handleProductDetailsAsync(createProduct())).resolves.toBe(false);

        expect(facade.productData.isLoading()).toBe(false);
        expect(toastService.error).toHaveBeenCalledWith('PRODUCT_LIST.DELETE_ERROR');
    });
});

describe('ProductListFacade filter dialog', () => {
    it('leaves the current overview in place when filters are dismissed or reapplied unchanged', () => {
        const defaults: ProductListFiltersDialogResult = {
            onlyMine: false,
            productTypes: [],
            caloriesFrom: null,
            caloriesTo: null,
            hasImage: null,
        };
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(null) }).mockReturnValueOnce({ afterClosed: () => of(defaults) });

        facade.openFilters();
        facade.openFilters();
        TestBed.tick();

        expect(dialogService.open).toHaveBeenLastCalledWith(expect.any(Function), { preset: 'form', data: defaults });
        expect(productService.query).not.toHaveBeenCalled();
        expect(productService.queryOverview).toHaveBeenCalledOnce();
        expect(facade.showRecentSection()).toBe(true);
    });

    it.each([false, true])('applies all catalog filters in one request, onlyMine=%s', onlyMine => {
        const filters: ProductListFiltersDialogResult = {
            onlyMine,
            productTypes: [ProductType.Fruit, ProductType.Vegetable],
            caloriesFrom: 20,
            caloriesTo: 150,
            hasImage: false,
        };
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(filters) });

        facade.openFilters();
        TestBed.tick();

        expect(productService.query).toHaveBeenCalledExactlyOnceWith(
            1,
            PRODUCT_LIST_PAGE_SIZE,
            expect.objectContaining({
                productTypes: filters.productTypes,
                caloriesFrom: filters.caloriesFrom,
                caloriesTo: filters.caloriesTo,
                hasImage: filters.hasImage,
            }),
            expect.objectContaining({ includePublic: !onlyMine }),
        );
        expect(facade.showRecentSection()).toBe(false);
        expect(facade.activeFilterChips().map(chip => chip.id)).toEqual([
            ...(onlyMine ? ['onlyMine'] : []),
            'type:Fruit',
            'type:Vegetable',
            'caloriesFrom',
            'caloriesTo',
            'hasImage',
        ]);

        facade.openFilters();

        expect(dialogService.open).toHaveBeenLastCalledWith(expect.any(Function), { preset: 'form', data: filters });
    });
});

describe('ProductListFacade search', () => {
    it('keeps embedded searches local even when an ancestor displays external results', () => {
        useDebounceTimers();
        const picker = createEnvironmentInjector([ProductListFacade], TestBed.inject(EnvironmentInjector));
        onTestFinished(() => {
            picker.destroy();
        });
        const local = picker.get(ProductListFacade);
        TestBed.tick();
        local.searchForm.search().value.set('banana');
        flushDebounce();
        expect(local.productData.items().map(product => product.id)).toEqual(['query-product']);
        expect(openFoodFactsService.search).not.toHaveBeenCalled();
        expect(local.offProducts()).toEqual([]);
    });

    it('keeps a mobile search visible with a query and closes an empty search after switching viewport', () => {
        isMobile.set(true);
        TestBed.tick();
        expect(facade.isMobileSearchVisible()).toBe(false);

        facade.toggleMobileSearch();
        expect(facade.isMobileSearchVisible()).toBe(true);
        facade.searchForm.search().value.set('pear');
        facade.toggleMobileSearch();
        expect(facade.isMobileSearchVisible()).toBe(true);
        facade.clearSearch();
        expect(facade.isMobileSearchVisible()).toBe(false);

        facade.toggleMobileSearch();
        isMobile.set(false);
        TestBed.tick();
        isMobile.set(true);
        TestBed.tick();
        expect(facade.isMobileSearchVisible()).toBe(false);
    });

    it('clears the current search', () => {
        facade.searchForm.search().value.set('banana');

        facade.clearSearch();

        expect(facade.searchValue()).toBe('');
    });
});

describe('ProductListFacade search results', () => {
    it('loads searched products and Open Food Facts suggestions', () => {
        useDebounceTimers();
        productService.query.mockClear();

        facade.searchForm.search().value.set('banana');
        flushDebounce();
        expect(productService.query).toHaveBeenCalledWith(
            1,
            PRODUCT_LIST_PAGE_SIZE,
            expect.objectContaining({ search: 'banana' }),
            expect.objectContaining({ includePublic: true }),
        );

        expect(openFoodFactsService.search).toHaveBeenCalledWith('banana', PRODUCT_LIST_OFF_SEARCH_LIMIT);
        expect(facade.searchValue()).toBe('banana');
        expect(facade.showRecentSection()).toBe(false);
        expect(facade.productData.items().map(product => product.id)).toEqual(['query-product']);
        expect(facade.offProducts()).toEqual([createOpenFoodFactsProduct()]);
    });

    it('reloads products without public items when only-mine filter is enabled', () => {
        productService.query.mockClear();

        facade.toggleOnlyMine();
        TestBed.tick();

        expect(facade.onlyMineFilter()).toBe(true);
        expect(productService.query).toHaveBeenCalledWith(
            1,
            PRODUCT_LIST_PAGE_SIZE,
            expect.anything(),
            expect.objectContaining({ includePublic: false }),
        );
    });

    it('ignores stale Open Food Facts responses from previous searches', async () => {
        useDebounceTimers();
        productService.query.mockClear();
        const firstSearch = new Subject<OpenFoodFactsProduct[]>();
        const secondSearch = new Subject<OpenFoodFactsProduct[]>();
        openFoodFactsService.search.mockReturnValueOnce(firstSearch.asObservable()).mockReturnValueOnce(secondSearch.asObservable());

        facade.searchForm.search().value.set('banana');
        flushDebounce();
        facade.searchForm.search().value.set('apple');
        flushDebounce();
        expect(openFoodFactsService.search).toHaveBeenCalledTimes(2);

        firstSearch.next([createOpenFoodFactsProduct({ barcode: 'stale', name: 'Stale banana' })]);
        firstSearch.complete();
        expect(facade.offProducts()).toEqual([]);

        const latest = createOpenFoodFactsProduct({ barcode: 'latest', name: 'Fresh apple' });
        secondSearch.next([latest]);
        secondSearch.complete();
        await TestBed.inject(ApplicationRef).whenStable();

        expect(facade.offProducts()).toEqual([latest]);
        expect(facade.offLoading()).toBe(false);
    });
});

describe('ProductListFacade favorites', () => {
    it('adds favorite product, syncs product state, and reloads favorites', () => {
        const product = createProduct({ id: entityId<'product'>('product-1'), isFavorite: false, favoriteProductId: null });
        facade.productData.setData(createPage([product]));

        facade.onProductFavoriteToggle(product);

        expect(favoriteProductService.add).toHaveBeenCalledWith('product-1', 'Test product', DEFAULT_PORTION_AMOUNT, 0);
        expect(favoriteProductService.getPage).not.toHaveBeenCalled();
        expect(facade.productData.items()[0]).toEqual(expect.objectContaining({ isFavorite: true, favoriteProductId: 'favorite-1' }));
        expect(facade.favoriteLoadingIds().size).toBe(0);
    });

    it('removes favorite product by looking up favorite id when product state has no favorite id', () => {
        const product = createProduct({ id: entityId<'product'>('product-1'), isFavorite: true, favoriteProductId: null });
        facade.productData.setData(createPage([product]));
        productService.getById.mockReturnValueOnce(of({ ...product, favoriteProductId: createFavoriteProduct().id }));

        facade.onProductFavoriteToggle(product);

        expect(favoriteProductService.getPage).not.toHaveBeenCalled();
        expect(favoriteProductService.remove).toHaveBeenCalledWith('favorite-1');
        expect(facade.productData.items()[0]).toEqual(expect.objectContaining({ isFavorite: false, favoriteProductId: null }));
        expect(facade.favoriteLoadingIds().size).toBe(0);
    });
});

describe('Product creation from the catalog', () => {
    it('uses a barcode search as the add form seed', () => {
        facade.searchForm.search().value.set('  0012345678901  ');
        facade.onAddProductClick();
        expect(navigationService.navigateToProductAddAsync).toHaveBeenCalledWith({ state: { barcode: '0012345678901' } });
    });

    it('opens the selected product when a legacy copy action has no separate snapshot', async () => {
        const source = createProduct();
        dialogService.open.mockReturnValue({ afterClosed: () => of(new ProductDetailActionResult(source.id, 'Duplicate', false)) });
        await facade.handleProductDetailsAsync(source);
        expect(navigationService.navigateToProductAddAsync).toHaveBeenCalledWith({ state: { copyFrom: source } });
    });
});

describe('ProductListFacade details dialog ownership', () => {
    it('opens only once during a rapid click on details and add, then allows a new dialog after close', async () => {
        const product = createProduct();
        const closed = new Subject<null>();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => closed });
        const details = facade.handleProductDetailsAsync(product);
        facade.onAddToMeal(product);
        await vi.waitFor(() => {
            expect(dialogService.open).toHaveBeenCalledOnce();
        });
        await expect(facade.handleProductDetailsAsync(product)).resolves.toBe(false);
        expect(dialogService.open).toHaveBeenCalledOnce();
        closed.next(null);
        await details;
        await facade.handleProductDetailsAsync(product);
        expect(dialogService.open).toHaveBeenCalledTimes(2);
    });

    it('allows reopening after a dialog creation error', async () => {
        dialogService.open.mockImplementationOnce(() => {
            throw new Error('Dialog unavailable');
        });
        await expect(facade.handleProductDetailsAsync(createProduct())).resolves.toBe(false);
        expect(toastService.error).toHaveBeenCalledWith('ERRORS.LOAD_FAILED_TITLE');
        await facade.handleProductDetailsAsync(createProduct());
        expect(dialogService.open).toHaveBeenCalledTimes(2);
    });
});

describe('ProductListFacade recent measurements and filters', () => {
    it('forwards a personal portion outside the recent preview to the same details flow', () => {
        const product = createProduct({ measurementRevision: 3, lastPortionAmount: 75 });
        facade.recentProducts.set([createProduct({ measurementRevision: 2, lastPortionAmount: 9 })]);
        const open = vi.spyOn(facade, 'handleProductDetailsAsync').mockResolvedValue(false);
        facade.onAddToMeal(product);
        expect(open).toHaveBeenCalledExactlyOnceWith(product);
        expect(quickMealService.addProductWithUndo).not.toHaveBeenCalled();
    });
    it('repeats only a positive finite amount', () => {
        for (const lastPortionAmount of [null, undefined, NaN, 0]) {
            facade.repeatPortion(createProduct({ lastPortionAmount }));
        }
        expect(quickMealService.addProductWithUndo).not.toHaveBeenCalled();
        const product = createProduct({ lastPortionAmount: DEFAULT_PORTION_AMOUNT });
        facade.repeatPortion(product);
        expect(quickMealService.addProductWithUndo).toHaveBeenCalledExactlyOnceWith(product, DEFAULT_PORTION_AMOUNT);
    });
    it('refreshes an outstanding catalog request when starring a product on a routed page', () => {
        const initial = readProductListQuery(convertToParamMap({}));
        const page = createEnvironmentInjector(
            [
                ProductListFacade,
                {
                    provide: PRODUCT_LIST_QUERY_STATE,
                    useValue: { initial, changes: new Subject(), writeAsync: vi.fn().mockResolvedValue(true) },
                },
            ],
            TestBed.inject(EnvironmentInjector),
        );
        onTestFinished(() => {
            page.destroy();
        });
        const loading = new Subject<ProductOverview>();
        productService.queryOverview.mockReturnValueOnce(loading);
        const catalog = page.get(ProductListFacade);
        TestBed.tick();
        expect(loading.observed).toBe(true);
        catalog.onProductFavoriteToggle(createProduct({ isFavorite: false }));
        TestBed.tick();
        expect(loading.observed).toBe(false);
        expect(catalog.productData.isLoading()).toBe(false);
    });
    it('reloads favorite-only results after adding and removing a star', () => {
        facade.favoritesOnly.set(true);
        const reload = vi.spyOn(facade, 'reloadCurrentPage');
        facade.onProductFavoriteToggle(createProduct({ isFavorite: false }));
        expect(reload).toHaveBeenCalledOnce();
        facade.onProductFavoriteToggle(createProduct({ isFavorite: true, favoriteProductId: createFavoriteProduct().id }));
        expect(reload).toHaveBeenCalledTimes(2);
    });
    it('applies an image filter without changing product types', () => {
        dialogService.open.mockReturnValueOnce({
            afterClosed: () => of({ onlyMine: false, productTypes: [], caloriesFrom: null, caloriesTo: null, hasImage: true }),
        });
        facade.openFilters();
        expect(facade.hasImageFilter()).toBe(true);
        expect(facade.selectedProductTypes()).toEqual([]);
    });
});

describe('ProductListFacade actions', () => {
    it('puts scanned barcode into search control', () => {
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of('4600000000000') });

        facade.openBarcodeScanner();

        expect(facade.searchModel().search).toBe('4600000000000');
    });

    it('does not apply a portion again when closing product details', async () => {
        const product = createProduct();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(undefined) });
        await facade.handleProductDetailsAsync(product);
        expect(dialogService.open).toHaveBeenLastCalledWith(
            expect.any(Function),
            expect.objectContaining({ preset: 'detail', data: product }),
        );
        expect(quickMealService.addProductWithUndo).not.toHaveBeenCalled();
    });
});

function useDebounceTimers(): void {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    onTestFinished(() => {
        vi.useRealTimers();
    });
}

function flushDebounce(): void {
    TestBed.tick();
    vi.advanceTimersByTime(ZERO_DEBOUNCE_MS);
    TestBed.tick();
}

function createPage(data: Product[]): PageOf<Product> {
    return {
        data,
        page: 1,
        limit: PRODUCT_LIST_PAGE_SIZE,
        totalPages: 1,
        totalItems: data.length,
    };
}

function createProduct(overrides: Partial<Product> = {}): Product {
    return {
        id: entityId<'product'>('product-1'),
        name: 'Test product',
        barcode: null,
        brand: null,
        productType: ProductType.Other,
        category: null,
        description: null,
        comment: null,
        imageUrl: null,
        imageAssetId: null,
        baseUnit: MeasurementUnit.G,
        baseAmount: DEFAULT_PORTION_AMOUNT,
        defaultPortionAmount: DEFAULT_PORTION_AMOUNT,
        caloriesPerBase: PRODUCT_CALORIES,
        proteinsPerBase: PRODUCT_PROTEINS,
        fatsPerBase: PRODUCT_FATS,
        carbsPerBase: PRODUCT_CARBS,
        fiberPerBase: 1,
        alcoholPerBase: 0,
        usageCount: 0,
        visibility: ProductVisibility.Private,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        isOwnedByCurrentUser: true,
        qualityScore: QUALITY_SCORE_GREEN,
        qualityGrade: 'green',
        ...overrides,
    };
}

function createFavoriteProduct(overrides: Partial<FavoriteProduct> = {}): FavoriteProduct {
    return {
        id: entityId<'favorite-product'>('favorite-1'),
        productId: entityId<'product'>('product-1'),
        name: 'Test product',
        createdAtUtc: utcInstant('2026-01-01T00:00:00Z'),
        productName: 'Test product',
        brand: null,
        barcode: null,
        comment: null,
        imageUrl: null,
        caloriesPerBase: PRODUCT_CALORIES,
        proteinsPerBase: PRODUCT_PROTEINS,
        fatsPerBase: PRODUCT_FATS,
        carbsPerBase: PRODUCT_CARBS,
        fiberPerBase: 1,
        alcoholPerBase: 0,
        qualityScore: QUALITY_SCORE_GREEN,
        qualityGrade: 'green',
        isOwnedByCurrentUser: true,
        baseUnit: MeasurementUnit.G,
        preferredPortionAmount: DEFAULT_PORTION_AMOUNT,
        defaultPortionAmount: DEFAULT_PORTION_AMOUNT,
        ...overrides,
    };
}

function createOpenFoodFactsProduct(overrides: Partial<OpenFoodFactsProduct> = {}): OpenFoodFactsProduct {
    return {
        barcode: '4600000000000',
        name: 'Banana',
        brand: 'Open Food Facts',
        category: 'Fruit',
        imageUrl: null,
        caloriesPer100G: PRODUCT_CALORIES,
        proteinsPer100G: PRODUCT_PROTEINS,
        fatsPer100G: PRODUCT_FATS,
        carbsPer100G: PRODUCT_CARBS,
        fiberPer100G: 1,
        ...overrides,
    };
}

it('treats a new response language as a fresh product query, even on the same page', () => {
    const pending = new Subject<ProductOverview>();
    productService.queryOverview.mockReturnValueOnce(pending);
    expect(facade.productData.hasCurrentData()).toBe(true);
    translateService.onLangChange.next({ lang: 'ru' });
    TestBed.tick();
    expect(facade.initialLoading()).toBe(true);
    expect(facade.productData.hasCurrentData()).toBe(false);
    pending.next({ allProducts: createPage([]), recentItems: [], favoriteItems: [], favoriteTotalCount: 0 });
    pending.complete();
    expect(facade.productData.hasCurrentData()).toBe(true);
    productService.queryOverview.mockReturnValueOnce(new Subject<ProductOverview>());
    facade.retryLoad();
    TestBed.tick();
    expect(facade.productData.isLoading()).toBe(true);
    expect(facade.initialLoading()).toBe(false);
});

describe('ProductListFacade request lifecycle', () => {
    it('cancels an obsolete overview when a search starts', () => {
        const old = new Subject<ProductOverview>();
        productService.queryOverview.mockReturnValue(old);
        translateService.onLangChange.next({ lang: 'en' });
        TestBed.tick();
        expect(old.observed).toBe(true);
        useDebounceTimers();

        facade.searchForm.search().value.set('rice');
        TestBed.tick();
        expect(old.observed).toBe(true);
        vi.advanceTimersByTime(ZERO_DEBOUNCE_MS);
        TestBed.tick();

        expect(old.observed).toBe(false);
        expect(facade.productData.items()[0]?.id).toBe('query-product');
        expect(facade.productData.isLoading()).toBe(false);
    });
    it('preserves the star and releases the busy state when adding fails', () => {
        const product = createProduct({ isFavorite: false });
        facade.productData.setData(createPage([product]));
        favoriteProductService.add.mockReturnValue(throwError(() => new Error('offline')));
        facade.onProductFavoriteToggle(product);
        expect(requiredItem(facade.productData.items(), 0).isFavorite).toBe(false);
        expect(facade.favoriteLoadingIds().size).toBe(0);
        expect(toastService.error).toHaveBeenCalledWith('PRODUCT_FAVORITES.ADD_ERROR');
    });
    it('opens favorites without fetching the full collection', () => {
        facade.openFavorites();
        expect(productService.getById).not.toHaveBeenCalled();
        expect(favoriteProductService.getPage).not.toHaveBeenCalled();
        const options = requiredItem(dialogService.open.mock.calls, 0)[1] as {
            size: string;
            data: { repeat: unknown; remove: unknown; restore: unknown };
        };
        expect(options.size).toBe('md');
        expect(typeof options.data.repeat).toBe('function');
        expect(typeof options.data.remove).toBe('function');
        expect(typeof options.data.restore).toBe('function');
    });
});

function pickerActions(): ProductFavoritesPickerData {
    facade.openFavorites();
    return (dialogService.open.mock.calls.at(-1)?.[1] as { data: ProductFavoritesPickerData }).data;
}

describe('Product favorites picker callbacks', () => {
    it('reloads a favorites-only page after removal and undo', () => {
        facade.favoritesOnly.set(true);
        const reload = vi.spyOn(facade, 'reloadCurrentPage');
        const callbacks = pickerActions();
        const favorite = createFavoriteProduct();
        callbacks.remove(favorite).subscribe();
        expect(reload).toHaveBeenCalledOnce();
        callbacks.restore(favorite).subscribe();
        expect(reload).toHaveBeenCalledTimes(2);
    });
    it('adds the current product with the saved portion amount', () => {
        const favorite = createFavoriteProduct({ preferredPortionAmount: DEFAULT_PORTION_AMOUNT });
        const product = createProduct({
            isFavorite: true,
            favoriteProductId: favorite.id,
            preferredPortionAmount: favorite.preferredPortionAmount,
        });
        productService.getById.mockReturnValue(of(product));
        let result: boolean | undefined;
        pickerActions()
            .repeat(favorite)
            .subscribe(value => {
                result = value;
            });
        expect(result).toBe(true);
        expect(quickMealService.addProductWithUndo).toHaveBeenCalledWith(product, DEFAULT_PORTION_AMOUNT);
    });
    it('does not add a product that is no longer accessible', () => {
        productService.getById.mockReturnValue(of(null));
        let result: boolean | undefined;
        pickerActions()
            .repeat(createFavoriteProduct())
            .subscribe(value => {
                result = value;
            });
        expect(result).toBe(false);
        expect(quickMealService.addProductWithUndo).not.toHaveBeenCalled();
    });
    it('rejects stale saved amounts even when a measurement changed back to its old unit', () => {
        const favorite = createFavoriteProduct({ measurementRevision: 2 });
        productService.getById.mockReturnValue(
            of(createProduct({ isFavorite: true, favoriteProductId: favorite.id, measurementRevision: 4 })),
        );
        const callbacks = pickerActions();
        const result = vi.fn();
        callbacks.repeat(favorite).subscribe(result);
        callbacks.restore(favorite).subscribe(result);
        expect(result.mock.calls).toEqual([[false], [false]]);
        expect(quickMealService.addProductWithUndo).not.toHaveBeenCalled();
        expect(favoriteProductService.add).not.toHaveBeenCalled();
    });
    it('rejects a stale unit both for adding to a meal and for undoing a favorite removal', () => {
        productService.getById.mockReturnValue(of(createProduct({ baseUnit: MeasurementUnit.PCS })));
        const favorite = createFavoriteProduct({ baseUnit: MeasurementUnit.G });
        const callbacks = pickerActions();
        const result = vi.fn();
        callbacks.repeat(favorite).subscribe(result);
        callbacks.restore(favorite).subscribe(result);
        expect(result.mock.calls).toEqual([[false], [false]]);
        expect(quickMealService.addProductWithUndo).not.toHaveBeenCalled();
        expect(favoriteProductService.add).not.toHaveBeenCalled();
    });
});

describe('ProductListFacade favorite picker changes', () => {
    it('synchronizes the count and card and uses the new favorite id after undo', () => {
        const favorite = createFavoriteProduct();
        facade.favoriteTotalCount.set(1);
        facade.productData.setData(createPage([createProduct({ isFavorite: true, favoriteProductId: favorite.id })]));
        const callbacks = pickerActions();
        callbacks.remove(favorite).subscribe();
        expect(facade.favoriteTotalCount()).toBe(0);
        expect(requiredItem(facade.productData.items(), 0).isFavorite).toBe(false);
        favoriteProductService.add.mockReturnValue(of(createFavoriteProduct({ id: entityId<'favorite-product'>('restored-id') })));
        callbacks.restore(favorite).subscribe();
        expect(facade.favoriteTotalCount()).toBe(1);
        expect(favorite.id).toBe('restored-id');
        expect(requiredItem(facade.productData.items(), 0).favoriteProductId).toBe('restored-id');
        callbacks.remove(favorite).subscribe();
        expect(favoriteProductService.remove).toHaveBeenLastCalledWith('restored-id');
    });

    it('keeps the picker removal visible when an older count finishes and reconciles the pending total', () => {
        const previous = new Subject<{ totalItems: number }>();
        const refreshed = new Subject<{ totalItems: number }>();
        favoriteProductService.getPage.mockReturnValueOnce(previous).mockReturnValueOnce(refreshed);
        facade.loadFavorites();

        const result = vi.fn();
        pickerActions().remove(createFavoriteProduct()).subscribe(result);
        expect(result).toHaveBeenCalledExactlyOnceWith(true);
        expect(facade.favoriteTotalCount()).toBe(0);
        previous.next({ totalItems: 2 });
        previous.complete();
        expect(facade.favoriteTotalCount()).toBe(0);

        refreshed.next({ totalItems: 1 });
        refreshed.complete();
        expect(facade.favoriteTotalCount()).toBe(1);
    });
});

describe('recent product visibility', () => {
    it('shows recent products only on the default first page and reloads them on return', () => {
        expect(facade.showRecentSection()).toBe(true);
        facade.currentPageIndex = 1;
        expect(facade.showRecentSection()).toBe(false);
        facade.currentPageIndex = 0;
        facade.searchModel.set({ search: 'apple', onlyMine: false });
        expect(facade.showRecentSection()).toBe(false);
        facade.searchModel.set({ search: null, onlyMine: true });
        expect(facade.showRecentSection()).toBe(false);
        facade.searchModel.set({ search: null, onlyMine: false });
        facade.hasImageFilter.set(false);
        expect(facade.showRecentSection()).toBe(false);
        facade.hasImageFilter.set(null);
        facade.onPageChange(0);
        TestBed.tick();
        expect(productService.queryOverview).toHaveBeenCalledTimes(2);
        expect(facade.showRecentSection()).toBe(true);
        expect(facade.allProductItems()).toHaveLength(2);
    });
});
