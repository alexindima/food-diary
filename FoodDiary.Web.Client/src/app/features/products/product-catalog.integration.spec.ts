import { Location } from '@angular/common';
import { HttpErrorResponse, type HttpRequest, HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { ChangeDetectionStrategy, Component, type Provider, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import {
    type CanActivateFn,
    GuardsCheckEnd,
    NavigationEnd,
    type ParamMap,
    provideRouter,
    Router,
    type Routes,
    withComponentInputBinding,
} from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { filter, firstValueFrom, of, Subject, take, tap, throwError } from 'rxjs';
import { beforeAll, describe, expect, it, type Mock, onTestFinished, vi } from 'vitest';

import { environment } from '../../../environments/environment';
import { waitForAsyncTasksAsync } from '../../../testing/async-testing';
import { requiredItem } from '../../../testing/required-item';
import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { BarcodeScannerComponent } from '../../components/shared/barcode-scanner/barcode-scanner';
import { APP_SEARCH_DEBOUNCE_MS } from '../../config/runtime-ui.tokens';
import { AuthService } from '../../services/auth.service';
import { NavigationService } from '../../services/navigation.service';
import type { FavoriteProductHttpResponse } from '../../shared/api/sdk/generated/model/favorite-product-http-response';
import type { ProductHttpResponse } from '../../shared/api/sdk/generated/model/product-http-response';
import { UserService } from '../../shared/api/user.service';
import type { PageOf } from '../../shared/models/page-of.data';
import {
    type FavoriteProduct,
    MeasurementUnit,
    type Product,
    type ProductOverview,
    ProductType,
    ProductVisibility,
} from '../../shared/models/product.data';
import { utcInstant } from '../../shared/models/semantics/date-value';
import { entityId } from '../../shared/models/semantics/entity-id';
import { BrowserWindowService } from '../../shared/platform/browser-window.service';
import { ViewportService } from '../../shared/platform/viewport.service';
import { NutritionDataInvalidationService } from '../../shared/state/nutrition-data-invalidation.service';
import { QuickMealService } from '../meals/contracts/quick-meal';
import { DAILY_NUTRITION } from '../statistics/contracts/daily-nutrition';
import { USDA_PRODUCT_LINK } from '../usda/contracts/usda-product-link';
import { FavoriteProductService } from './api/favorite-product.service';
import { OpenFoodFactsService } from './api/open-food-facts.service';
import { ProductService } from './api/product.service';
import { ProductDetailActionResult } from './components/detail/product-detail-lib/product-detail.types';
import { ProductAddDialogComponent } from './dialogs/product-add-dialog/product-add-dialog';
import { ProductFavoritesPickerComponent } from './dialogs/product-favorites-picker/product-favorites-picker';
import { ProductListDialogComponent } from './dialogs/product-list-dialog/product-list-dialog';
import { ProductListFacade } from './lib/list/product-list.facade';
import productRoutes from './product.routes';

@Component({ template: '<h1>Other page</h1>', changeDetection: ChangeDetectionStrategy.OnPush })
class OtherPageComponent {}

const catalogRoutes: Routes = [
    { path: 'products', children: productRoutes },
    { path: 'other', component: OtherPageComponent },
];

@Component({
    selector: 'fd-test-independent-dialog',
    template: '<p>Independent dialog</p>',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class IndependentDialogComponent {}

const PAGE_SIZE = 10;
const REQUESTED_PAGE = 5;
const LAST_AVAILABLE_PAGE = 2;
const CATALOG_ITEM = makeProduct('olive-oil', 'Olive oil');
const RECENT_ITEM = { ...makeProduct('peanut-butter', 'Peanut butter'), lastPortionAmount: 75 };
const COFFEE_ITEM = makeProduct('filter-coffee', 'Filter coffee');
const SCANNED_BARCODE = '4006381333931';
const FILTER_MIN_CALORIES = 40;
const FILTER_MAX_CALORIES = 120;

type ProductMocks = {
    [Method in 'queryOverview' | 'query' | 'getById' | 'deleteById']: Mock<ProductService[Method]>;
};

type CatalogFixture = {
    products: ProductMocks;
    lookup: Mock<OpenFoodFactsService['search']>;
    navigateToEdit: Mock<NavigationService['navigateToProductEditAsync']>;
    navigateToAdd: Mock<NavigationService['navigateToProductAddAsync']>;
    navigateToProducts: Mock<NavigationService['navigateToProductListAsync']>;
    openDialog: Mock;
    closePicker: Mock<(result: Product | null) => void>;
    showError: Mock<FdUiToastService['error']>;
    removeFavorite: Mock<FavoriteProductService['remove']>;
    readFavorites: Mock<FavoriteProductService['getPage']>;
    addFavorite: Mock<FavoriteProductService['add']>;
    addToMeal: Mock<QuickMealService['addProduct']>;
};

function favoriteMocks(): Pick<CatalogFixture, 'removeFavorite' | 'addFavorite' | 'readFavorites'> {
    return {
        removeFavorite: vi.fn<FavoriteProductService['remove']>(),
        addFavorite: vi.fn<FavoriteProductService['add']>(),
        readFavorites: vi
            .fn<FavoriteProductService['getPage']>()
            .mockReturnValue(of({ data: [], page: 1, limit: 1, totalItems: 0, totalPages: 1 })),
    };
}

function configureCatalog(realDialogs = false, queryGuard?: CanActivateFn): CatalogFixture {
    const products: ProductMocks = {
        queryOverview: vi
            .fn<ProductService['queryOverview']>()
            .mockReturnValue(
                of({ allProducts: page([CATALOG_ITEM]), recentItems: [RECENT_ITEM], favoriteItems: [], favoriteTotalCount: 1 }),
            ),
        query: vi.fn<ProductService['query']>().mockReturnValue(of(page([CATALOG_ITEM]))),
        getById: vi.fn<ProductService['getById']>().mockReturnValue(of(CATALOG_ITEM)),
        deleteById: vi.fn<ProductService['deleteById']>().mockReturnValue(of(void 0)),
    };
    const lookup = vi.fn<OpenFoodFactsService['search']>().mockReturnValue(of([]));
    const navigateToEdit = vi.fn<NavigationService['navigateToProductEditAsync']>().mockResolvedValue(undefined);
    const navigateToAdd = vi.fn<NavigationService['navigateToProductAddAsync']>().mockResolvedValue(undefined);
    const navigateToProducts = vi.fn<NavigationService['navigateToProductListAsync']>().mockImplementation(async () => {
        await TestBed.inject(Router).navigateByUrl('/products');
    });
    const openDialog = vi.fn().mockReturnValue({ afterClosed: () => of(null) });
    const closePicker = vi.fn<(result: Product | null) => void>();
    const showError = vi.fn<FdUiToastService['error']>();
    const favorites = favoriteMocks();
    const addToMeal = vi.fn<QuickMealService['addProduct']>();
    const routes: Routes =
        queryGuard === undefined
            ? catalogRoutes
            : [
                  { ...requiredItem(catalogRoutes, 0), canActivate: [queryGuard], runGuardsAndResolvers: 'paramsOrQueryParamsChange' },
                  requiredItem(catalogRoutes, 1),
              ];
    TestBed.configureTestingModule({
        providers: [
            provideRouter(routes, withComponentInputBinding()),
            provideTranslateTesting(),
            ...boundaryProviders(addToMeal),
            { provide: ProductService, useValue: products },
            { provide: OpenFoodFactsService, useValue: { search: lookup } },
            {
                provide: NavigationService,
                useValue: {
                    navigateToProductEditAsync: navigateToEdit,
                    navigateToProductAddAsync: navigateToAdd,
                    navigateToProductListAsync: navigateToProducts,
                },
            },
            ...(realDialogs ? [] : [{ provide: FdUiDialogService, useValue: { open: openDialog } }]),
            { provide: FdUiDialogRef, useValue: { close: closePicker } },
            { provide: FdUiToastService, useValue: { error: showError, success: vi.fn() } },
            { provide: AuthService, useValue: { isAuthenticated: signal(true), getUserId: vi.fn().mockReturnValue('owner') } },
            { provide: UserService, useValue: { user: signal({ id: 'owner', timeZoneId: null }) } },
            { provide: DAILY_NUTRITION, useValue: vi.fn().mockReturnValue(of(null)) },
            {
                provide: FavoriteProductService,
                useValue: {
                    getPage: favorites.readFavorites,
                    remove: favorites.removeFavorite,
                    add: favorites.addFavorite,
                },
            },
        ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setFallbackLang('en');
    translate.use('en');
    return {
        products,
        lookup,
        navigateToEdit,
        navigateToAdd,
        navigateToProducts,
        openDialog,
        closePicker,
        showError,
        addToMeal,
        ...favorites,
    };
}

function boundaryProviders(addToMeal: QuickMealService['addProduct']): Provider[] {
    return [
        { provide: APP_SEARCH_DEBOUNCE_MS, useValue: 0 },
        { provide: ViewportService, useValue: { isMobile: signal(false) } },
        {
            provide: QuickMealService,
            useValue: {
                items: signal([]),
                hasItems: signal(false),
                isSaving: signal(false),
                captureDraftSession: () => signal(true),
                addProduct: addToMeal,
                addProductWithUndo: (product: Product, amount: number): boolean => {
                    addToMeal(product, amount);
                    return true;
                },
            },
        },
        { provide: USDA_PRODUCT_LINK, useValue: { getFoodDetail: vi.fn(), linkProduct: vi.fn(), unlinkProduct: vi.fn() } },
    ];
}

function makeProduct(id: string, name: string): Product {
    return {
        id: entityId<'product'>(id),
        name,
        baseUnit: MeasurementUnit.G,
        productType: ProductType.Other,
        baseAmount: 100,
        defaultPortionAmount: 100,
        caloriesPerBase: 120,
        proteinsPerBase: 2,
        fatsPerBase: 6,
        carbsPerBase: 14,
        fiberPerBase: 0,
        alcoholPerBase: 0,
        usageCount: 1,
        visibility: ProductVisibility.Private,
        createdAt: new Date('2026-05-01T00:00:00Z'),
        isOwnedByCurrentUser: true,
        qualityScore: 80,
        qualityGrade: 'green',
    };
}

function favoriteFor(product: Product): FavoriteProduct {
    return {
        ...product,
        id: entityId<'favorite-product'>(`favorite-${product.id}`),
        productId: product.id,
        name: null,
        productName: product.name,
        createdAtUtc: utcInstant('2026-05-01T00:00:00Z'),
        preferredPortionAmount: 150,
    };
}

function page(data: Product[], number = 1, totalPages = 1): PageOf<Product> {
    return { data, page: number, totalPages, limit: PAGE_SIZE, totalItems: (totalPages - 1) * PAGE_SIZE + data.length };
}

function catalogRoot(harness: RouterTestingHarness): HTMLElement {
    const host = harness.routeNativeElement;
    if (host === null) {
        throw new Error('Expected the catalog route to be rendered');
    }
    return host;
}

function button(host: HTMLElement, selector: string): HTMLButtonElement {
    const found = host.querySelector(selector);
    if (!(found instanceof HTMLButtonElement)) {
        throw new TypeError(`Expected a catalog button matching ${selector}`);
    }
    return found;
}

function searchInput(harness: RouterTestingHarness): HTMLInputElement {
    const found = catalogRoot(harness).querySelector('.product-list__desktop-search input');
    if (!(found instanceof HTMLInputElement)) {
        throw new TypeError('Expected the catalog search input');
    }
    return found;
}

async function waitForCatalogAsync(harness: RouterTestingHarness, text: string): Promise<void> {
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(catalogRoot(harness).textContent).toContain(text);
    });
}

it('reopens a completed tour from the catalogue help action and highlights the toolbar again', async () => {
    configureCatalog();
    const harness = await RouterTestingHarness.create('/products');
    await waitForCatalogAsync(harness, CATALOG_ITEM.name);
    const tour = TestBed.inject(FdTourService);
    onTestFinished(() => {
        tour.close();
    });
    const help = button(catalogRoot(harness), 'button[aria-label="PRODUCT_LIST.TOUR.START_TOUR"]');

    help.click();
    harness.detectChanges();
    expect(tour.activeTour()?.id).toBe('product-list');
    expect(tour.target()?.getAttribute('data-tour-id')).toBe('product-list-actions');
    tour.complete();
    expect(tour.activeTour()).toBeNull();

    help.click();
    harness.detectChanges();
    expect(tour.activeStep()?.id).toBe('actions');
    expect(tour.target()?.getAttribute('data-tour-id')).toBe('product-list-actions');
});

describe('Routed product catalog state', () => {
    it('opens with URL filters and refreshes the unfiltered first page when the user clears them', async () => {
        const { products } = configureCatalog();
        const harness = await RouterTestingHarness.create('/products?search=olive&onlyMine=true&campaign=summer');
        const router = TestBed.inject(Router);
        await waitForCatalogAsync(harness, CATALOG_ITEM.name);
        const host = catalogRoot(harness);
        expect(searchInput(harness).value).toBe('olive');
        expect(host.querySelector('button[value="mine"][aria-checked="true"]')).toBeInstanceOf(HTMLButtonElement);
        expect(host.textContent).not.toContain(RECENT_ITEM.name);
        expect(requiredItem(products.queryOverview.mock.calls, 0)[0].includePublic).toBe(false);

        button(host, 'button[value="all"]').click();
        await vi.waitFor(() => {
            expect(router.parseUrl(router.url).queryParams).toEqual({ search: 'olive', campaign: 'summer' });
        });
        button(host, 'button[aria-label="PRODUCT_LIST.SEARCH_CLEAR"]').click();
        await vi.waitFor(() => {
            expect(router.parseUrl(router.url).queryParams).toEqual({ campaign: 'summer' });
        });
        await waitForCatalogAsync(harness, RECENT_ITEM.name);

        expect(searchInput(harness).value).toBe('');
        expect(host.querySelector('.active-filters__chip')).toBeNull();
        expect(host.querySelector('button[value="all"][aria-checked="true"]')).toBeInstanceOf(HTMLButtonElement);
        expect(products.queryOverview.mock.lastCall?.[0].includePublic).toBe(true);
    });

    it('replaces an out-of-range page with the server’s last page and renders only that page', async () => {
        const { products } = configureCatalog();
        products.queryOverview.mockReturnValueOnce(
            of({
                allProducts: page([], REQUESTED_PAGE, LAST_AVAILABLE_PAGE),
                recentItems: [RECENT_ITEM],
                favoriteItems: [],
                favoriteTotalCount: 0,
            }),
        );
        products.query.mockReturnValueOnce(of(page([COFFEE_ITEM], LAST_AVAILABLE_PAGE, LAST_AVAILABLE_PAGE)));
        const router = TestBed.inject(Router);
        const navigate = vi.spyOn(router, 'navigate');
        const harness = await RouterTestingHarness.create(`/products?page=${REQUESTED_PAGE}&campaign=summer`);
        await waitForCatalogAsync(harness, COFFEE_ITEM.name);

        expect(router.parseUrl(router.url).queryParams).toEqual({ page: String(LAST_AVAILABLE_PAGE), campaign: 'summer' });
        expect(navigate).toHaveBeenCalledWith([], expect.objectContaining({ replaceUrl: true, queryParamsHandling: 'merge' }));
        expect(requiredItem(products.query.mock.calls, 0)[0]).toBe(LAST_AVAILABLE_PAGE);
        expect(catalogRoot(harness).textContent).not.toContain(RECENT_ITEM.name);
    });
});

describe('Routed catalog pagination', () => {
    it('scrolls the catalog header into view and shows the selected page', async () => {
        const { products } = configureRealCatalogDialogs();
        products.queryOverview.mockReturnValueOnce(
            of({
                allProducts: page([CATALOG_ITEM], 1, LAST_AVAILABLE_PAGE),
                recentItems: [],
                favoriteItems: [],
                favoriteTotalCount: 0,
            }),
        );
        products.query.mockReturnValueOnce(of(page([COFFEE_ITEM], LAST_AVAILABLE_PAGE, LAST_AVAILABLE_PAGE)));
        const harness = await RouterTestingHarness.create('/products');
        const host = catalogRoot(harness);
        const header = host.querySelector('fd-page-header');
        const pagination = host.querySelector('fd-ui-pagination');
        if (!(header instanceof HTMLElement) || !(pagination instanceof HTMLElement)) {
            throw new Error('Expected a catalog header and pagination');
        }
        const scroll = vi.fn<HTMLElement['scrollIntoView']>();
        Object.defineProperty(header, 'scrollIntoView', { value: scroll });

        dialogButton(pagination, String(LAST_AVAILABLE_PAGE)).click();
        await waitForCatalogAsync(harness, COFFEE_ITEM.name);

        expect(scroll).toHaveBeenCalledExactlyOnceWith({ behavior: 'smooth', block: 'start' });
        expect(products.query).toHaveBeenCalledWith(LAST_AVAILABLE_PAGE, PAGE_SIZE, expect.any(Object), expect.any(Object));
        expect(host.textContent).not.toContain(CATALOG_ITEM.name);
        const router = TestBed.inject(Router);
        expect(router.parseUrl(router.url).queryParams).toEqual({ page: String(LAST_AVAILABLE_PAGE) });
    });
});

describe('Routed catalog quick meal actions', () => {
    it('repeats the last measured portion without a second confirmation', async () => {
        const { addToMeal, openDialog } = configureCatalog();
        const harness = await RouterTestingHarness.create('/products');
        const host = catalogRoot(harness);
        expect(host.querySelector('.recent-products__item')?.textContent).toContain(RECENT_ITEM.name);

        button(host, '.recent-products__item').click();

        expect(addToMeal).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ id: RECENT_ITEM.id, name: RECENT_ITEM.name }),
            RECENT_ITEM.lastPortionAmount,
        );
        expect(openDialog).not.toHaveBeenCalled();
    });
});

describe('Routed catalog advanced filters', () => {
    it('keeps an invalid range local and updates the URL only when the corrected filters are applied', async () => {
        vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }));
        configureCatalog(true);
        onTestFinished(() => {
            vi.unstubAllGlobals();
        });
        const router = TestBed.inject(Router);
        const harness = await RouterTestingHarness.create('/products?search=olive&campaign=summer');
        button(catalogRoot(harness), 'button[aria-label="PRODUCT_LIST.FILTERS_BUTTON"]').click();
        TestBed.tick();
        const dialog = document.querySelector('fd-product-list-filters-dialog');
        if (!(dialog instanceof HTMLElement)) {
            throw new Error('Product filters dialog did not open');
        }
        button(dialog, 'button[aria-label="PRODUCT_MANAGE.PRODUCT_TYPE_OPTIONS.FRUIT"]').click();
        expect(dialog.textContent).not.toContain('PRODUCT_LIST.FILTER_MY_PRODUCTS');
        dialogButton(dialog, 'PRODUCT_LIST.FILTER_IMAGE_WITH').click();
        setFilterNumber(dialog, 'PRODUCT_LIST.MIN_KCAL', FILTER_MAX_CALORIES);
        setFilterNumber(dialog, 'PRODUCT_LIST.MAX_KCAL', FILTER_MIN_CALORIES);
        dialogButton(dialog, 'PRODUCT_LIST.FILTER_APPLY_BUTTON').click();
        TestBed.tick();

        expect(dialog.textContent).toContain('PRODUCT_LIST.FILTER_CALORIES_ORDER');
        expect(router.parseUrl(router.url).queryParams).toEqual({ search: 'olive', campaign: 'summer' });
        setFilterNumber(dialog, 'PRODUCT_LIST.MIN_KCAL', FILTER_MIN_CALORIES);
        setFilterNumber(dialog, 'PRODUCT_LIST.MAX_KCAL', FILTER_MAX_CALORIES);
        dialogButton(dialog, 'PRODUCT_LIST.FILTER_APPLY_BUTTON').click();
        await vi.waitFor(() => {
            expect(router.parseUrl(router.url).queryParams).toEqual({
                search: 'olive',
                campaign: 'summer',
                types: ProductType.Fruit,
                caloriesFrom: String(FILTER_MIN_CALORIES),
                caloriesTo: String(FILTER_MAX_CALORIES),
                hasImage: 'true',
            });
        });
        expect(dialog.isConnected).toBe(false);
    });
});

function dialogButton(dialog: HTMLElement, label: string): HTMLButtonElement {
    const action = Array.from(dialog.querySelectorAll('button')).find(candidate => {
        const labelText = candidate.querySelector('.fd-ui-button__label')?.textContent ?? candidate.textContent;
        return labelText.trim() === label;
    });
    if (action === undefined) {
        throw new Error(`Expected a product filter action with label ${label}`);
    }
    return action;
}

describe('Routed catalog filter ownership', () => {
    it('closes the drafted filters on route departure and leaves an unrelated dialog open', async () => {
        const { products } = configureRealCatalogDialogs();
        const route = '/products?search=olive&campaign=summer';
        const harness = await RouterTestingHarness.create(route);
        await waitForCatalogAsync(harness, CATALOG_ITEM.name);
        products.query.mockClear();
        const filters = openCatalogFilters(harness);
        setFilterNumber(filters, 'PRODUCT_LIST.MIN_KCAL', FILTER_MIN_CALORIES);
        harness.detectChanges();
        const independent = TestBed.inject(FdUiDialogService).open(IndependentDialogComponent, { closeOnNavigation: false });
        expect(document.querySelector('fd-test-independent-dialog')?.textContent).toContain('Independent dialog');

        await harness.navigateByUrl('/other', OtherPageComponent);
        expect(catalogRoot(harness).textContent).toContain('Other page');
        expect(filters.isConnected).toBe(false);
        expect(document.querySelector('fd-test-independent-dialog')).not.toBeNull();
        expect(products.query).not.toHaveBeenCalled();

        independent.close();
        await harness.navigateByUrl(route);
        const reopened = openCatalogFilters(harness);
        expect(reopened.querySelector<HTMLInputElement>('input[aria-label="PRODUCT_LIST.MIN_KCAL"]')?.value).toBe('');
    });

    it('does not fetch on an unchanged apply and keeps existing filters when switching catalog ownership', async () => {
        const { products } = configureRealCatalogDialogs();
        const router = TestBed.inject(Router);
        const filters = { search: 'olive', types: ProductType.Fruit, caloriesFrom: String(FILTER_MIN_CALORIES), hasImage: 'false' };
        const url = router.createUrlTree(['/products'], { queryParams: filters });
        const harness = await RouterTestingHarness.create(router.serializeUrl(url));
        await waitForCatalogAsync(harness, CATALOG_ITEM.name);
        products.query.mockClear();

        const unchanged = openCatalogFilters(harness);
        dialogButton(unchanged, 'PRODUCT_LIST.FILTER_APPLY_BUTTON').click();
        TestBed.tick();
        expect(unchanged.isConnected).toBe(false);
        expect(router.parseUrl(router.url).queryParams).toEqual(filters);
        expect(products.query).not.toHaveBeenCalled();

        button(catalogRoot(harness), 'button[value="mine"]').click();
        await vi.waitFor(() => {
            expect(router.parseUrl(router.url).queryParams).toEqual({ ...filters, onlyMine: 'true' });
            expect(products.query).toHaveBeenCalledExactlyOnceWith(
                1,
                PAGE_SIZE,
                expect.objectContaining({ productTypes: [ProductType.Fruit], caloriesFrom: FILTER_MIN_CALORIES, hasImage: false }),
                expect.objectContaining({ includePublic: false }),
            );
        });
    });
});

function configureRealCatalogDialogs(): CatalogFixture {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }));
    const fixture = configureCatalog(true);
    const dialogs = TestBed.inject(FdUiDialogService);
    onTestFinished(() => {
        dialogs.closeAll();
        vi.unstubAllGlobals();
    });
    return fixture;
}

function openCatalogFilters(harness: RouterTestingHarness): HTMLElement {
    button(catalogRoot(harness), 'button[aria-label="PRODUCT_LIST.FILTERS_BUTTON"]').click();
    TestBed.tick();
    const dialog = document.querySelector('fd-product-list-filters-dialog');
    if (!(dialog instanceof HTMLElement)) {
        throw new Error('Expected the current catalog filters');
    }
    return dialog;
}

function favoriteCount(host: HTMLElement): string | undefined {
    return host.querySelector('button[value="favorites"]')?.textContent.trim().split(' ').at(-1);
}

function setFilterNumber(dialog: HTMLElement, label: string, value: number): void {
    const control = dialog.querySelector(`input[aria-label="${label}"]`);
    if (!(control instanceof HTMLInputElement)) {
        throw new Error(`Expected a product filter control with label ${label}`);
    }
    control.value = String(value);
    control.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Routed catalog barcode scanner', () => {
    it('keeps a cancelled scan from changing the search and applies a successful scan to the same route', async () => {
        const { openDialog, products } = configureCatalog();
        openDialog.mockReturnValueOnce({ afterClosed: () => of(null) }).mockReturnValueOnce({ afterClosed: () => of(SCANNED_BARCODE) });
        const harness = await RouterTestingHarness.create('/products?search=olive&campaign=summer');
        const router = TestBed.inject(Router);
        const scan = button(catalogRoot(harness), 'button[aria-label="PRODUCT_LIST.SCAN_BARCODE"]');
        scan.click();
        expect(searchInput(harness).value).toBe('olive');
        expect(products.query).not.toHaveBeenCalled();
        expect(openDialog).toHaveBeenCalledExactlyOnceWith(BarcodeScannerComponent, { size: 'lg' });

        scan.click();
        await vi.waitFor(() => {
            expect(router.parseUrl(router.url).queryParams).toEqual({ search: SCANNED_BARCODE, campaign: 'summer' });
            expect(products.query).toHaveBeenCalledExactlyOnceWith(
                1,
                PAGE_SIZE,
                expect.objectContaining({ search: SCANNED_BARCODE }),
                expect.any(Object),
            );
        });
        expect(searchInput(harness).value).toBe(SCANNED_BARCODE);
    });

    it('releases a pending scan when the catalog route is left', async () => {
        const { openDialog, products } = configureCatalog();
        const closed = new Subject<string | null>();
        const close = vi.fn<() => void>();
        openDialog.mockReturnValueOnce({ afterClosed: () => closed, close });
        const harness = await RouterTestingHarness.create('/products');
        button(catalogRoot(harness), 'button[aria-label="PRODUCT_LIST.SCAN_BARCODE"]').click();
        expect(closed.observed).toBe(true);

        await harness.navigateByUrl('/other');

        expect(closed.observed).toBe(false);
        expect(close).toHaveBeenCalledOnce();
        closed.next(SCANNED_BARCODE);
        closed.complete();
        expect(products.query).not.toHaveBeenCalled();
        expect(catalogRoot(harness).textContent).toContain('Other page');
    });
});

describe('Routed catalog favorite removal', () => {
    it('preserves the starred card and count after failure, then removes it by its stored favorite id on retry', async () => {
        const { products, removeFavorite, showError } = configureCatalog();
        const favoriteId = entityId<'favorite-product'>('favorite-olive-oil');
        const starred = { ...CATALOG_ITEM, isFavorite: true, favoriteProductId: favoriteId };
        products.queryOverview.mockReturnValueOnce(
            of({ allProducts: page([starred, COFFEE_ITEM]), recentItems: [RECENT_ITEM], favoriteItems: [], favoriteTotalCount: 1 }),
        );
        const request = new Subject<void>();
        removeFavorite.mockReturnValueOnce(request).mockReturnValueOnce(of(void 0));
        const harness = await RouterTestingHarness.create('/products');
        const host = catalogRoot(harness);
        const remove = button(host, 'button[aria-label^="PRODUCT_DETAIL.REMOVE_FAVORITE"]');
        const count = button(host, 'button[value="favorites"]');

        remove.click();
        harness.detectChanges();
        expect(remove.disabled).toBe(true);
        expect(count.textContent).toContain('1');
        request.error(new Error('Favorite removal unavailable'));
        harness.detectChanges();
        expect(showError).toHaveBeenCalledExactlyOnceWith('PRODUCT_FAVORITES.REMOVE_ERROR');
        expect(remove.disabled).toBe(false);
        expect(count.textContent).toContain('1');

        remove.click();
        harness.detectChanges();
        expect(removeFavorite).toHaveBeenCalledTimes(2);
        expect(removeFavorite).toHaveBeenLastCalledWith(favoriteId);
        expect(products.getById).not.toHaveBeenCalled();
        expect(host.querySelector('button[aria-label^="PRODUCT_DETAIL.REMOVE_FAVORITE"]')).toBeNull();
        expect(count.textContent).toContain('0');
        expect(host.textContent).toContain(COFFEE_ITEM.name);
    });
});

describe('Routed catalog stale and pending favorite state', () => {
    it('clears a stale star without subtracting another saved product from the count', async () => {
        const { products, readFavorites, removeFavorite, showError } = configureCatalog();
        const stale: Product = {
            ...CATALOG_ITEM,
            isFavorite: true,
            favoriteProductId: null,
        };
        const saved = favoriteFor(COFFEE_ITEM);
        products.queryOverview.mockReturnValueOnce(
            of({
                allProducts: page([
                    stale,
                    {
                        ...COFFEE_ITEM,
                        isFavorite: true,
                        favoriteProductId: saved.id,
                    },
                ]),
                recentItems: [stale],
                favoriteItems: [saved],
                favoriteTotalCount: 1,
            }),
        );
        products.getById.mockReturnValueOnce(of(CATALOG_ITEM));
        const harness = await RouterTestingHarness.create('/products');
        const host = catalogRoot(harness);

        button(host, '.product-catalog__favorite button[aria-label^="PRODUCT_DETAIL.REMOVE_FAVORITE"]').click();
        harness.detectChanges();

        expect(products.getById).toHaveBeenCalledExactlyOnceWith(stale.id);
        expect(readFavorites).not.toHaveBeenCalled();
        expect(removeFavorite).not.toHaveBeenCalled();
        expect(host.querySelectorAll('.product-catalog__favorite button[aria-label^="PRODUCT_DETAIL.REMOVE_FAVORITE"]')).toHaveLength(1);
        expect(favoriteCount(host)).toBe('1');
        expect(showError).not.toHaveBeenCalled();
    });

    it('starts only one removal when the same star is activated twice before rendering', async () => {
        const { products, removeFavorite } = configureCatalog();
        const favorite = favoriteFor(CATALOG_ITEM);
        const starred: Product = {
            ...CATALOG_ITEM,
            isFavorite: true,
            favoriteProductId: favorite.id,
        };
        products.queryOverview.mockReturnValueOnce(
            of({
                allProducts: page([starred]),
                recentItems: [starred],
                favoriteItems: [favorite],
                favoriteTotalCount: 1,
            }),
        );
        const request = new Subject<void>();
        removeFavorite.mockReturnValueOnce(request);
        const harness = await RouterTestingHarness.create('/products');
        const host = catalogRoot(harness);
        const star = button(host, 'button[aria-label^="PRODUCT_DETAIL.REMOVE_FAVORITE"]');

        star.click();
        star.click();
        expect(removeFavorite).toHaveBeenCalledExactlyOnceWith(favorite.id);
        harness.detectChanges();
        expect(star.disabled).toBe(true);
        request.next();
        request.complete();
        harness.detectChanges();

        expect(host.querySelector('button[aria-label^="PRODUCT_DETAIL.REMOVE_FAVORITE"]')).toBeNull();
        expect(favoriteCount(host)).toBe('0');
    });
});

function openFavoritesPicker(harness: RouterTestingHarness): HTMLElement {
    button(catalogRoot(harness), '.product-list__favorites-trigger button').click();
    TestBed.tick();
    const picker = document.querySelector('fd-product-favorites-picker');
    if (!(picker instanceof HTMLElement)) {
        throw new TypeError('Expected the favorites dialog to open');
    }
    return picker;
}

function configureFavoritesPicker(): CatalogFixture {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }));
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    const catalog = configureCatalog(true);
    const favorite = favoriteFor(CATALOG_ITEM);
    catalog.readFavorites.mockReturnValue(
        of({
            data: [favorite],
            page: 1,
            limit: PAGE_SIZE,
            totalPages: 1,
            totalItems: 1,
        }),
    );
    return catalog;
}

describe('Rendered catalog favorites picker', () => {
    it('restores a favorite with no custom name and uses the restored id on the next removal', async () => {
        const { products, removeFavorite, addFavorite } = configureFavoritesPicker();
        const favorite = favoriteFor(CATALOG_ITEM);
        const restored = {
            ...favorite,
            id: entityId<'favorite-product'>('restored-olive-oil'),
        };
        const starred: Product = {
            ...CATALOG_ITEM,
            isFavorite: true,
            favoriteProductId: favorite.id,
        };
        products.queryOverview.mockReturnValueOnce(
            of({
                allProducts: page([starred]),
                recentItems: [starred],
                favoriteItems: [favorite],
                favoriteTotalCount: 1,
            }),
        );
        removeFavorite.mockReturnValue(of(void 0));
        addFavorite.mockReturnValue(of(restored));
        const harness = await RouterTestingHarness.create('/products');
        const host = catalogRoot(harness);
        const picker = openFavoritesPicker(harness);
        const removeSelector = 'button[aria-label^="PRODUCT_DETAIL.REMOVE_FAVORITE"]';

        button(picker, removeSelector).click();
        TestBed.tick();
        expect(removeFavorite).toHaveBeenCalledExactlyOnceWith(favorite.id);
        expect(favoriteCount(host)).toBe('0');
        expect(host.querySelector(removeSelector)).toBeNull();

        dialogButton(picker, 'PRODUCT_FAVORITES.UNDO').click();
        TestBed.tick();
        expect(addFavorite).toHaveBeenCalledExactlyOnceWith(favorite.productId, undefined, favorite.preferredPortionAmount, 0);
        expect(favoriteCount(host)).toBe('1');
        expect(host.querySelector(removeSelector)).not.toBeNull();

        button(picker, removeSelector).click();
        expect(removeFavorite).toHaveBeenLastCalledWith(restored.id);
    });

    it('keeps an inaccessible favorite in the picker and uses the current product when access returns', async () => {
        const { products, addToMeal } = configureFavoritesPicker();
        const harness = await RouterTestingHarness.create('/products');
        const picker = openFavoritesPicker(harness);
        const currentProduct: Product = {
            ...CATALOG_ITEM,
            name: 'Olive oil with updated packaging',
            isFavorite: true,
            favoriteProductId: favoriteFor(CATALOG_ITEM).id,
            preferredPortionAmount: favoriteFor(CATALOG_ITEM).preferredPortionAmount,
            imageUrl: '/current-front.jpg',
            images: [
                { imageAssetId: null, imageUrl: '/current-front.jpg' },
                { imageAssetId: null, imageUrl: '/current-back.jpg' },
            ],
        };
        products.getById.mockReturnValueOnce(of(null)).mockReturnValueOnce(of(currentProduct));

        dialogButton(picker, 'PRODUCT_FAVORITES.ADD').click();
        TestBed.tick();
        expect(picker.querySelector('[role="alert"]')?.textContent.trim()).toBe('PRODUCT_FAVORITES.ADD_ERROR');
        expect(addToMeal).not.toHaveBeenCalled();

        dialogButton(picker, 'PRODUCT_FAVORITES.ADD').click();
        TestBed.tick();
        expect(products.getById).toHaveBeenCalledTimes(2);
        expect(addToMeal).toHaveBeenCalledExactlyOnceWith(currentProduct, favoriteFor(CATALOG_ITEM).preferredPortionAmount);
        expect(picker.isConnected).toBe(false);
    });
});

describe('Catalog favorites picker ownership', () => {
    it('closes the picker and cancels a pending add when the user leaves the catalog', async () => {
        const { products, addToMeal } = configureFavoritesPicker();
        const pending = new Subject<Product | null>();
        products.getById.mockReturnValueOnce(pending);
        const harness = await RouterTestingHarness.create('/products');
        const picker = openFavoritesPicker(harness);

        try {
            dialogButton(picker, 'PRODUCT_FAVORITES.ADD').click();
            expect(pending.observed).toBe(true);

            await harness.navigateByUrl('/other');
            expect(catalogRoot(harness).textContent).toContain('Other page');
            await vi.waitFor(() => {
                expect(picker.isConnected).toBe(false);
            });
            expect(pending.observed).toBe(false);
            pending.next(CATALOG_ITEM);
            pending.complete();
            expect(addToMeal).not.toHaveBeenCalled();
        } finally {
            TestBed.inject(FdUiDialogService).closeAll();
        }
    });
});

const OLIVE_OIL_FAVORITE = {
    id: 'acdc8816-aebf-42f3-8203-4c334b9e7074',
    productId: 'acdc8816-aebf-42f3-8203-4c334b9e7075',
    productName: 'Olive oil',
    createdAtUtc: '2026-05-01T00:00:00Z',
    baseUnit: 'G',
    defaultPortionAmount: 100,
    preferredPortionAmount: 100,
    caloriesPerBase: 884,
    proteinsPerBase: 0,
    fatsPerBase: 100,
    carbsPerBase: 0,
    fiberPerBase: 0,
    alcoholPerBase: 0,
    qualityScore: 80,
    qualityGrade: 'green',
    isOwnedByCurrentUser: true,
} satisfies FavoriteProductHttpResponse;

describe('Catalog favorites search and removal', () => {
    it('keeps a removed favorite out of a search typed just before removal', async () => {
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
        TestBed.overrideProvider(FavoriteProductService, { useFactory: () => new FavoriteProductService() });
        configureFavoritesPicker();
        const http = TestBed.inject(HttpTestingController);
        const dialogs = TestBed.inject(FdUiDialogService);
        onTestFinished(() => {
            dialogs.closeAll();
            http.verify();
        });

        const harness = await RouterTestingHarness.create('/products');
        const picker = openFavoritesPicker(harness);
        const url = environment.apiUrls.favoriteProducts;
        const search = 'oil';
        const searchDelayMs = 300;
        const favorite = OLIVE_OIL_FAVORITE;
        const remaining = {
            ...favorite,
            id: 'acdc8816-aebf-42f3-8203-4c334b9e7076',
            productId: 'acdc8816-aebf-42f3-8203-4c334b9e7077',
            productName: 'Sesame oil',
        };
        const isPage = (request: HttpRequest<unknown>, term: string): boolean =>
            request.method === 'GET' && request.url === `${url}/page` && request.params.get('search') === term;
        const flushPage = (request: TestRequest, entries: FavoriteProductHttpResponse[]): void => {
            expect(request.request.params.get('page')).toBe('1');
            expect(request.request.params.get('limit')).toBe(String(PAGE_SIZE));
            request.flush({ data: entries, page: 1, limit: PAGE_SIZE, totalItems: entries.length, totalPages: 1 });
        };
        flushPage(
            http.expectOne(request => isPage(request, '')),
            [favorite, remaining],
        );
        TestBed.tick();

        const input = picker.querySelector('fd-ui-input input');
        if (!(input instanceof HTMLInputElement)) {
            throw new Error('Expected a real favorites search input');
        }
        const remove = button(picker, 'fd-favorite-product-row button[aria-label^="PRODUCT_DETAIL.REMOVE_FAVORITE"]');
        expect(remove.disabled).toBe(false);
        expect(picker.textContent).toContain(favorite.productName);
        vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
        onTestFinished(() => {
            vi.useRealTimers();
        });

        input.value = search;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        remove.click();
        const removal = http.expectOne({ method: 'DELETE', url: `${url}/${favorite.id}` });
        TestBed.tick();
        expect(input.disabled).toBe(true);

        await vi.advanceTimersByTimeAsync(searchDelayMs);
        const earlySearches = http.match(request => isPage(request, search));
        for (const request of earlySearches) {
            flushPage(request, [favorite, remaining]);
        }
        TestBed.tick();

        removal.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        TestBed.tick();
        await vi.advanceTimersByTimeAsync(0);
        const releasedSearches = http.match(request => isPage(request, search));
        for (const request of releasedSearches) {
            flushPage(request, [remaining]);
        }
        TestBed.tick();

        const titles = Array.from(picker.querySelectorAll('fd-favorite-product-row strong'), title => title.textContent.trim());
        expect(titles).toEqual([remaining.productName]);
        expect(input.value).toBe(search);
        expect(input.disabled).toBe(false);
        expect(earlySearches).toHaveLength(0);
        expect(releasedSearches).toHaveLength(1);
    });
});

describe('Catalog favorite count freshness', () => {
    it('synchronizes a detail mutation even if the dialog is dismissed without a result', async () => {
        const { products, readFavorites, addFavorite } = configureRealCatalogDialogs();
        const favorite = favoriteFor(CATALOG_ITEM);
        addFavorite.mockReturnValueOnce(of(favorite));
        const harness = await RouterTestingHarness.create('/products');
        const host = catalogRoot(harness);
        button(host, '.product-catalog__open').click();
        await vi.waitFor(() => {
            TestBed.tick();
            expect(document.querySelector('fd-product-detail .product-detail__favorite-btn button:enabled')).toBeInstanceOf(
                HTMLButtonElement,
            );
        });
        const detail = document.querySelector('fd-product-detail');
        if (!(detail instanceof HTMLElement)) {
            throw new Error('Product details are missing');
        }
        button(detail, '.product-detail__favorite-btn button').click();
        TestBed.tick();
        expect(favoriteCount(host)).toBe('2');
        expect(host.querySelector('.product-catalog__favorite button[aria-label^="PRODUCT_DETAIL.REMOVE_FAVORITE"]')).toBeInstanceOf(
            HTMLButtonElement,
        );
        TestBed.inject(FdUiDialogService).closeAll();
        TestBed.tick();
        expect(products.queryOverview).toHaveBeenCalledOnce();
        expect(products.getById).toHaveBeenCalledExactlyOnceWith(CATALOG_ITEM.id);
        expect(readFavorites).not.toHaveBeenCalled();
    });

    it('keeps the newer overview count when a previously pending count finishes later', async () => {
        const { products, readFavorites } = configureCatalog();
        const count = new Subject<PageOf<FavoriteProduct>>();
        readFavorites.mockReturnValueOnce(count);
        const harness = await RouterTestingHarness.create('/products');
        const host = catalogRoot(harness);
        products.queryOverview.mockReturnValueOnce(
            of({ allProducts: page([CATALOG_ITEM]), recentItems: [RECENT_ITEM], favoriteItems: [], favoriteTotalCount: 2 }),
        );
        const list = harness.fixture.debugElement.query(By.css('fd-product-list-page')).injector.get(ProductListFacade);
        list.loadFavorites();
        list.reloadCurrentPage();
        TestBed.tick();
        expect(favoriteCount(host)).toBe('2');
        count.next({ data: [], page: 1, limit: 1, totalItems: 1, totalPages: 1 });
        count.complete();
        harness.detectChanges();
        expect(favoriteCount(host)).toBe('2');
    });
});

describe('Catalog favorite load recovery', () => {
    it('keeps the header count when a count read fails and restores it on the next refresh', async () => {
        const { readFavorites, showError } = configureCatalog();
        readFavorites.mockReturnValueOnce(throwError(() => new Error('Favorites temporarily unavailable')));
        const harness = await RouterTestingHarness.create('/products');
        const host = catalogRoot(harness);
        const list = harness.fixture.debugElement.query(By.css('fd-product-list-page')).injector.get(ProductListFacade);
        list.loadFavorites();
        harness.detectChanges();
        expect(showError).toHaveBeenCalledExactlyOnceWith('PRODUCT_FAVORITES.LOAD_ERROR');
        expect(favoriteCount(host)).toBe('1');
        expect(host.textContent).toContain(CATALOG_ITEM.name);
        list.loadFavorites();
        harness.detectChanges();
        expect(favoriteCount(host)).toBe('0');
        expect(readFavorites.mock.calls).toEqual([
            [1, 1],
            [1, 1],
        ]);
        expect(showError).toHaveBeenCalledOnce();
    });

    it('retries a failed favorites request from its alert and reports a subsequent empty search', async () => {
        const { readFavorites } = configureFavoritesPicker();
        const initial = new Subject<PageOf<FavoriteProduct>>();
        readFavorites.mockReturnValueOnce(initial);
        const harness = await RouterTestingHarness.create('/products');
        const picker = openFavoritesPicker(harness);
        expect(picker.textContent).toContain('PRODUCT_FAVORITES.LOADING');
        expect(initial.observed).toBe(true);
        initial.error(new Error('Favorites temporarily unavailable'));

        await vi.waitFor(() => {
            TestBed.tick();
            expect(picker.querySelector('[role="alert"]')?.textContent.trim()).toBe('PRODUCT_FAVORITES.LOAD_ERROR');
        });
        expect(picker.querySelector('fd-favorite-product-row')).toBeNull();
        dialogButton(picker, 'PRODUCT_FAVORITES.RETRY').click();
        TestBed.tick();

        expect(readFavorites.mock.calls).toEqual([
            [1, PAGE_SIZE, ''],
            [1, PAGE_SIZE, ''],
        ]);
        expect(picker.querySelector('[role="alert"]')).toBeNull();
        expect(picker.querySelector('fd-favorite-product-row')?.textContent).toContain(CATALOG_ITEM.name);
        const input = picker.querySelector<HTMLInputElement>('input');
        if (input === null) {
            throw new Error('Expected the favorites search input');
        }
        readFavorites.mockReturnValueOnce(of({ data: [], page: 1, limit: PAGE_SIZE, totalItems: 0, totalPages: 1 }));
        input.value = '  missing product  ';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await vi.waitFor(() => {
            TestBed.tick();
            expect(picker.textContent).toContain('PRODUCT_FAVORITES.NO_RESULTS');
        });

        expect(readFavorites).toHaveBeenLastCalledWith(1, PAGE_SIZE, 'missing product');
        expect(picker.querySelector('fd-favorite-product-row')).toBeNull();
        expect(picker.querySelector('[role="alert"]')).toBeNull();
    });
});

describe('Catalog favorite row presentation', () => {
    it('shows nutrients for the saved portion and keeps missing measurements distinct from zero', async () => {
        const { readFavorites } = configureFavoritesPicker();
        const favorite: FavoriteProduct = { ...favoriteFor(CATALOG_ITEM), unknownNutrients: ['proteinsPerBase'] };
        readFavorites.mockReturnValue(of({ data: [favorite], page: 1, limit: PAGE_SIZE, totalItems: 1, totalPages: 1 }));
        const harness = await RouterTestingHarness.create('/products');
        const picker = openFavoritesPicker(harness);
        expect(picker.querySelector('.favorite-row__calories')?.textContent).toContain('180');
        expect(picker.querySelector('.favorite-row__content')?.textContent).toContain('150');
        expect(picker.querySelector('.nutrient-badges__chip--protein .nutrient-badges__chip-value')?.textContent).toContain('—');
        expect(picker.querySelector('.nutrient-badges__chip--fiber .nutrient-badges__chip-value')?.textContent).toContain('0');
    });
    it('keeps the saved name after a failed photo and leaves an unsuccessful undo available for retry', async () => {
        const { readFavorites, removeFavorite, addFavorite } = configureFavoritesPicker();
        const favorite = { ...favoriteFor(CATALOG_ITEM), name: '  Pantry oil  ', imageUrl: '/saved-oil.jpg' };
        readFavorites.mockReturnValue(of({ data: [favorite], page: 1, limit: PAGE_SIZE, totalItems: 1, totalPages: 1 }));
        removeFavorite.mockReturnValue(of(void 0));
        addFavorite.mockReturnValueOnce(throwError(() => new Error('Restore temporarily unavailable'))).mockReturnValue(of(favorite));
        const harness = await RouterTestingHarness.create('/products');
        const picker = openFavoritesPicker(harness);
        const row = picker.querySelector('fd-favorite-product-row');
        const image = row?.querySelector('img');
        if (row === null || image === undefined || image === null) {
            throw new Error('Expected a favorites row with its saved photo');
        }
        expect(row.querySelector('strong')?.textContent.trim()).toBe('Pantry oil');
        expect(image.getAttribute('src')).toBe('/saved-oil.jpg');

        image.dispatchEvent(new Event('error'));
        TestBed.tick();

        expect(row.querySelector('img')).toBeNull();
        expect(row.querySelector('.favorite-row__media fd-ui-icon')).not.toBeNull();
        expect(row.querySelector('strong')?.textContent.trim()).toBe('Pantry oil');

        button(picker, 'button[aria-label^="PRODUCT_DETAIL.REMOVE_FAVORITE"]').click();
        TestBed.tick();
        dialogButton(picker, 'PRODUCT_FAVORITES.UNDO').click();
        TestBed.tick();

        const status = row.querySelector('[role="status"]')?.textContent;
        expect(status).toContain('PRODUCT_FAVORITES.RESTORE_ERROR');
        expect(status).toContain('Pantry oil');
        dialogButton(picker, 'PRODUCT_FAVORITES.UNDO').click();
        TestBed.tick();

        expect(addFavorite).toHaveBeenCalledTimes(2);
        expect(row.querySelector('[role="status"]')).toBeNull();
        expect(row.querySelector('strong')?.textContent.trim()).toBe('Pantry oil');
    });
});

describe('Catalog favorite undo pagination', () => {
    it('still reaches the last page when undo restores a favorite under a new ID', async () => {
        const { readFavorites, removeFavorite, addFavorite, products } = configureFavoritesPicker();
        const lastPage = 3;
        const favorites = Array.from({ length: PAGE_SIZE * 2 + 1 }, (_, index) =>
            favoriteFor(makeProduct(`saved-${index + 1}`, `Saved product ${index + 1}`)),
        );
        const firstOnSecondPage = requiredItem(favorites, PAGE_SIZE);
        const originalId = firstOnSecondPage.id;
        products.getById.mockReturnValueOnce(of(makeProduct(firstOnSecondPage.productId, firstOnSecondPage.productName)));
        const replacement = { ...firstOnSecondPage, id: entityId<'favorite-product'>('restored-page-two-favorite') };
        readFavorites.mockImplementation((current = 1, limit = PAGE_SIZE) => {
            const offset = (current - 1) * limit;
            return of({
                data: favorites.slice(offset, offset + limit),
                page: current,
                limit,
                totalItems: favorites.length,
                totalPages: lastPage,
            });
        });
        removeFavorite.mockReturnValue(of(void 0));
        addFavorite.mockReturnValue(of(replacement));
        const harness = await RouterTestingHarness.create('/products');
        const picker = openFavoritesPicker(harness);

        dialogButton(picker, 'PAGINATION.NEXT').click();
        TestBed.tick();
        expect(readFavorites).toHaveBeenLastCalledWith(2, PAGE_SIZE, '');
        expect(picker.querySelector('fd-favorite-product-row strong')?.textContent.trim()).toBe(firstOnSecondPage.productName);

        button(picker, 'button[aria-label^="PRODUCT_DETAIL.REMOVE_FAVORITE"]').click();
        TestBed.tick();
        expect(removeFavorite).toHaveBeenCalledExactlyOnceWith(originalId);
        dialogButton(picker, 'PRODUCT_FAVORITES.UNDO').click();
        TestBed.tick();
        expect(addFavorite).toHaveBeenCalledExactlyOnceWith(
            firstOnSecondPage.productId,
            undefined,
            firstOnSecondPage.preferredPortionAmount,
            0,
        );

        dialogButton(picker, 'PAGINATION.NEXT').click();
        TestBed.tick();

        expect(readFavorites).toHaveBeenLastCalledWith(lastPage, PAGE_SIZE, '');
        expect(picker.querySelector('[aria-current="page"]')?.textContent.trim()).toBe(String(lastPage));
        expect(picker.querySelector('fd-favorite-product-row strong')?.textContent.trim()).toBe(favorites.at(-1)?.productName);
    });
});

describe('Routed catalog language changes', () => {
    it('refreshes localized products without changing the active search or ownership filter', async () => {
        const { products } = configureCatalog();
        const localized = makeProduct(CATALOG_ITEM.id, 'Оливковое масло');
        products.queryOverview.mockReturnValueOnce(
            of({ allProducts: page([CATALOG_ITEM]), recentItems: [], favoriteItems: [], favoriteTotalCount: 0 }),
        );
        const harness = await RouterTestingHarness.create('/products?search=olive&onlyMine=true&campaign=summer');
        await waitForCatalogAsync(harness, CATALOG_ITEM.name);
        products.queryOverview.mockReturnValueOnce(
            of({ allProducts: page([localized]), recentItems: [], favoriteItems: [], favoriteTotalCount: 0 }),
        );

        await firstValueFrom(TestBed.inject(TranslateService).use('ru'));
        await waitForCatalogAsync(harness, localized.name);

        expect(products.queryOverview).toHaveBeenCalledTimes(2);
        expect(products.queryOverview.mock.lastCall?.[0]).toMatchObject({
            includePublic: false,
            filters: { search: 'olive' },
        });
        const router = TestBed.inject(Router);
        expect(router.parseUrl(router.url).queryParams).toEqual({ search: 'olive', onlyMine: 'true', campaign: 'summer' });
        expect(catalogRoot(harness).textContent).not.toContain(CATALOG_ITEM.name);
    });
});

describe('Catalog request lifecycle', () => {
    it('does not normalize an obsolete page when the next URL commits before its inputs update', async () => {
        const { products } = configureCatalog();
        const stale = new Subject<ProductOverview>();
        products.queryOverview.mockReturnValueOnce(stale);
        products.query.mockReturnValueOnce(of(page([COFFEE_ITEM])));
        const harness = await RouterTestingHarness.create(`/products?page=${REQUESTED_PAGE}&search=olive`);
        const router = TestBed.inject(Router);
        const replacement = '/products?search=coffee';
        router.events
            .pipe(
                filter(event => event instanceof NavigationEnd && event.urlAfterRedirects === replacement),
                take(1),
            )
            .subscribe(() => {
                stale.next({
                    allProducts: page([], REQUESTED_PAGE, LAST_AVAILABLE_PAGE),
                    recentItems: [],
                    favoriteItems: [],
                    favoriteTotalCount: 0,
                });
            });

        await harness.navigateByUrl(replacement);
        await waitForCatalogAsync(harness, COFFEE_ITEM.name);

        expect(router.url).toBe(replacement);
        expect(products.query).toHaveBeenCalledTimes(1);
        expect(products.query.mock.calls[0]?.[2]?.search).toBe('coffee');
    });

    it('cancels superseded search requests and keeps the current results when the external lookup fails', async () => {
        const { products, lookup } = configureCatalog();
        const oldProducts = new Subject<PageOf<Product>>();
        const oldLookup = new Subject<never[]>();
        products.query.mockReturnValueOnce(oldProducts).mockReturnValueOnce(of(page([COFFEE_ITEM])));
        lookup.mockReturnValueOnce(oldLookup).mockReturnValueOnce(throwError(() => new Error('External lookup failed')));
        const harness = await RouterTestingHarness.create('/products');
        await harness.navigateByUrl('/products?search=olive');
        expect(oldProducts.observed).toBe(true);
        expect(oldLookup.observed).toBe(true);

        await harness.navigateByUrl('/products?search=coffee');
        await waitForCatalogAsync(harness, COFFEE_ITEM.name);
        expect(oldProducts.observed).toBe(false);
        expect(oldLookup.observed).toBe(false);
        oldProducts.next(page([CATALOG_ITEM]));
        harness.detectChanges();

        expect(catalogRoot(harness).textContent).not.toContain(CATALOG_ITEM.name);
        expect(catalogRoot(harness).querySelector('fd-error-state')).toBeNull();
        expect(catalogRoot(harness).querySelector('fd-product-list-off-section fd-skeleton-card')).toBeNull();
    });

    it('shows a failed catalog search and retries the same committed query from its error action', async () => {
        const { products } = configureCatalog();
        const harness = await RouterTestingHarness.create('/products');
        products.query.mockReturnValueOnce(throwError(() => new Error('Catalog unavailable'))).mockReturnValueOnce(of(page([COFFEE_ITEM])));
        await harness.navigateByUrl('/products?search=coffee');
        const host = catalogRoot(harness);
        expect(host.querySelector('fd-error-state [role="alert"]')).not.toBeNull();
        expect(searchInput(harness).value).toBe('coffee');

        button(host, 'fd-error-state button').click();
        await waitForCatalogAsync(harness, COFFEE_ITEM.name);
        expect(host.querySelector('fd-error-state')).toBeNull();
        expect(products.query.mock.calls.map(call => call[2]?.search)).toEqual(['coffee', 'coffee']);
    });
});

describe('Catalog responses before a typed search commits', () => {
    it.each(['results', 'error'] as const)('keeps obsolete %s hidden while the latest search loads', async previousOutcome => {
        const { products } = configureCatalog();
        const oldSearch = new Subject<PageOf<Product>>();
        const oldResult = makeProduct('aged-olives', 'Aged green olives');
        products.query.mockReturnValueOnce(oldSearch).mockReturnValueOnce(of(page([COFFEE_ITEM])));
        const harness = await RouterTestingHarness.create('/products');
        const router = TestBed.inject(Router);
        await harness.navigateByUrl('/products?search=olive');
        expect(oldSearch.observed).toBe(true);

        const input = searchInput(harness);
        input.value = 'coffee';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        harness.detectChanges();
        expect(router.parseUrl(router.url).queryParams).toEqual({ search: 'olive' });
        expect(oldSearch.observed).toBe(true);

        if (previousOutcome === 'results') {
            oldSearch.next(page([oldResult]));
            oldSearch.complete();
        } else {
            oldSearch.error(new Error('Previous catalog search failed'));
        }
        harness.detectChanges();

        const host = catalogRoot(harness);
        expect(host.textContent).not.toContain(oldResult.name);
        expect(host.querySelector('fd-error-state')).toBeNull();
        expect(searchInput(harness).value).toBe('coffee');

        await waitForCatalogAsync(harness, COFFEE_ITEM.name);
        expect(router.parseUrl(router.url).queryParams).toEqual({ search: 'coffee' });
        expect(products.query.mock.calls.map(call => call[2]?.search)).toEqual(['olive', 'coffee']);
        expect(host.querySelector('fd-error-state')).toBeNull();
        expect(host.textContent).not.toContain(oldResult.name);
    });

    it('keeps an obsolete overview failure hidden after the user starts searching', async () => {
        const { products } = configureCatalog();
        const overview = new Subject<ProductOverview>();
        products.queryOverview.mockReturnValueOnce(overview);
        products.query.mockReturnValueOnce(of(page([COFFEE_ITEM])));
        const harness = await RouterTestingHarness.create('/products');
        const router = TestBed.inject(Router);

        const input = searchInput(harness);
        input.value = 'coffee';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        harness.detectChanges();
        expect(router.url).toBe('/products');
        expect(overview.observed).toBe(true);
        overview.error(new Error('Previous catalog overview failed'));
        harness.detectChanges();

        expect(catalogRoot(harness).querySelector('fd-error-state')).toBeNull();
        expect(searchInput(harness).value).toBe('coffee');
        await waitForCatalogAsync(harness, COFFEE_ITEM.name);
        expect(products.queryOverview).toHaveBeenCalledOnce();
        expect(products.query.mock.calls.map(call => call[2]?.search)).toEqual(['coffee']);
        expect(router.parseUrl(router.url).queryParams).toEqual({ search: 'coffee' });
    });
});

describe('Retried catalog search and filter navigation', () => {
    it('retries a rejected search route using the term the user typed', async () => {
        const { products } = configureCatalogWithRejectedNavigation(query => query.get('search') === 'coffee');
        products.query.mockReturnValueOnce(of(page([COFFEE_ITEM])));
        const harness = await RouterTestingHarness.create('/products?campaign=summer');
        const router = TestBed.inject(Router);
        await waitForCatalogAsync(harness, RECENT_ITEM.name);

        const input = searchInput(harness);
        input.value = 'coffee';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await waitForCatalogNavigationErrorAsync(harness);
        expect(router.parseUrl(router.url).queryParams).toEqual({ campaign: 'summer' });
        expect(searchInput(harness).value).toBe('coffee');
        expect(products.query).not.toHaveBeenCalled();

        button(catalogRoot(harness), 'fd-error-state button').click();
        await waitForCatalogAsync(harness, COFFEE_ITEM.name);
        expect(router.parseUrl(router.url).queryParams).toEqual({ search: 'coffee', campaign: 'summer' });
        expect(products.query).toHaveBeenCalledExactlyOnceWith(
            1,
            PAGE_SIZE,
            expect.objectContaining({ search: 'coffee' }),
            expect.objectContaining({ includePublic: true }),
        );
        expect(catalogRoot(harness).querySelector('fd-error-state')).toBeNull();
    });

    it('keeps the committed ownership filter after its reset fails and lets the user clear it again', async () => {
        const { products } = configureCatalogWithRejectedNavigation(query => !query.has('onlyMine'));
        const harness = await RouterTestingHarness.create('/products?onlyMine=true&campaign=summer');
        const router = TestBed.inject(Router);
        await waitForCatalogAsync(harness, CATALOG_ITEM.name);

        button(catalogRoot(harness), 'button[value="all"]').click();
        await waitForCatalogNavigationErrorAsync(harness);
        expect(router.parseUrl(router.url).queryParams).toEqual({ onlyMine: 'true', campaign: 'summer' });
        expect(catalogRoot(harness).querySelector('button[value="mine"][aria-checked="true"]')).toBeInstanceOf(HTMLButtonElement);
        expect(products.query).not.toHaveBeenCalled();

        button(catalogRoot(harness), 'fd-error-state button').click();
        await waitForCatalogAsync(harness, CATALOG_ITEM.name);
        expect(products.query).toHaveBeenCalledExactlyOnceWith(
            1,
            PAGE_SIZE,
            expect.anything(),
            expect.objectContaining({ includePublic: false }),
        );

        button(catalogRoot(harness), 'button[value="all"]').click();
        await waitForCatalogAsync(harness, RECENT_ITEM.name);
        expect(router.parseUrl(router.url).queryParams).toEqual({ campaign: 'summer' });
        expect(catalogRoot(harness).querySelector('.active-filters__chip')).toBeNull();
    });
});

describe('Retried catalog page normalization', () => {
    it('retries an invalid page cleanup while preserving unrelated URL parameters', async () => {
        const { products } = configureCatalogWithRejectedNavigation(query => !query.has('page'));
        const harness = await RouterTestingHarness.create('/products?page=invalid&campaign=summer');
        const router = TestBed.inject(Router);
        await waitForCatalogNavigationErrorAsync(harness);
        expect(router.parseUrl(router.url).queryParams).toEqual({ page: 'invalid', campaign: 'summer' });

        button(catalogRoot(harness), 'fd-error-state button').click();
        await waitForCatalogAsync(harness, RECENT_ITEM.name);
        await vi.waitFor(() => {
            expect(router.parseUrl(router.url).queryParams).toEqual({ campaign: 'summer' });
        });
        expect(products.queryOverview.mock.calls.map(([request]) => request.page)).toEqual([1, 1]);
        expect(products.query).not.toHaveBeenCalled();
    });

    it('retries the server page correction and shows the newly fetched last catalog page', async () => {
        const { products } = configureCatalogWithRejectedNavigation(query => query.get('page') === String(LAST_AVAILABLE_PAGE));
        const outOfRange = page([], REQUESTED_PAGE, LAST_AVAILABLE_PAGE);
        products.queryOverview.mockReturnValueOnce(
            of({ allProducts: outOfRange, recentItems: [], favoriteItems: [], favoriteTotalCount: 0 }),
        );
        products.query
            .mockReturnValueOnce(of(outOfRange))
            .mockReturnValueOnce(of(page([COFFEE_ITEM], LAST_AVAILABLE_PAGE, LAST_AVAILABLE_PAGE)));
        const harness = await RouterTestingHarness.create(`/products?page=${REQUESTED_PAGE}&campaign=summer`);
        const router = TestBed.inject(Router);
        await waitForCatalogNavigationErrorAsync(harness);
        expect(router.parseUrl(router.url).queryParams).toEqual({ page: String(REQUESTED_PAGE), campaign: 'summer' });
        expect(products.query).not.toHaveBeenCalled();

        button(catalogRoot(harness), 'fd-error-state button').click();
        await waitForCatalogAsync(harness, COFFEE_ITEM.name);
        expect(router.parseUrl(router.url).queryParams).toEqual({ page: String(LAST_AVAILABLE_PAGE), campaign: 'summer' });
        expect(products.query.mock.calls.map(([requestedPage]) => requestedPage)).toEqual([REQUESTED_PAGE, LAST_AVAILABLE_PAGE]);
        expect(catalogRoot(harness).querySelector('fd-error-state')).toBeNull();
    });
});

function configureCatalogWithRejectedNavigation(shouldReject: (query: ParamMap) => boolean): CatalogFixture {
    let rejected = false;
    return configureCatalog(false, route => {
        if (!rejected && shouldReject(route.queryParamMap)) {
            rejected = true;
            throw new Error('Catalog navigation interrupted');
        }
        return true;
    });
}

async function waitForCatalogNavigationErrorAsync(harness: RouterTestingHarness): Promise<void> {
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(catalogRoot(harness).querySelector('fd-error-state [role="alert"]')).not.toBeNull();
    });
}

describe('Catalog deletion and route ownership', () => {
    it('keeps the product visible on a failed deletion and refreshes the list on retry', async () => {
        const { openDialog, products, showError } = configureCatalog();
        const detailResult = new ProductDetailActionResult(RECENT_ITEM.id, 'Delete');
        openDialog.mockReturnValue({ afterClosed: () => of(detailResult) });
        products.deleteById.mockReturnValueOnce(throwError(() => new Error('Product could not be deleted')));
        const harness = await RouterTestingHarness.create('/products');
        const host = catalogRoot(harness);

        button(host, '.product-catalog__open').click();
        await vi.dynamicImportSettled();
        await vi.waitFor(() => {
            expect(showError).toHaveBeenCalledExactlyOnceWith('PRODUCT_LIST.DELETE_ERROR');
        });
        harness.detectChanges();
        expect(host.textContent).toContain(RECENT_ITEM.name);
        expect(products.queryOverview).toHaveBeenCalledOnce();

        products.queryOverview.mockReturnValueOnce(
            of({ allProducts: page([COFFEE_ITEM]), recentItems: [], favoriteItems: [], favoriteTotalCount: 0 }),
        );
        button(host, '.product-catalog__open').click();
        await vi.dynamicImportSettled();
        await waitForCatalogAsync(harness, COFFEE_ITEM.name);

        expect(products.deleteById.mock.calls).toEqual([[RECENT_ITEM.id], [RECENT_ITEM.id]]);
        expect(host.textContent).not.toContain(RECENT_ITEM.name);
        expect(showError).toHaveBeenCalledOnce();
    });

    it('cancels a pending deletion on route departure without reporting a save failure', async () => {
        const { openDialog, products, showError } = configureCatalog();
        const deletion = new Subject<void>();
        products.deleteById.mockReturnValueOnce(deletion);
        openDialog.mockReturnValueOnce({ afterClosed: () => of(new ProductDetailActionResult(RECENT_ITEM.id, 'Delete')) });
        const harness = await RouterTestingHarness.create('/products');
        button(catalogRoot(harness), '.product-catalog__open').click();
        await vi.dynamicImportSettled();
        await vi.waitFor(() => {
            expect(products.deleteById).toHaveBeenCalledExactlyOnceWith(RECENT_ITEM.id);
            expect(deletion.observed).toBe(true);
        });

        await harness.navigateByUrl('/other');
        await harness.fixture.whenStable();
        expect(deletion.observed).toBe(false);
        expect(showError).not.toHaveBeenCalled();
        expect(products.queryOverview).toHaveBeenCalledOnce();
    });

    it('refreshes the catalog after a confirmed deletion while the route remains open', async () => {
        const { openDialog, products, showError } = configureCatalog();
        const deletion = new Subject<void>();
        products.deleteById.mockReturnValueOnce(deletion);
        openDialog.mockReturnValueOnce({ afterClosed: () => of(new ProductDetailActionResult(RECENT_ITEM.id, 'Delete')) });
        const harness = await RouterTestingHarness.create('/products');
        products.queryOverview.mockReturnValueOnce(
            of({ allProducts: page([COFFEE_ITEM]), recentItems: [], favoriteItems: [], favoriteTotalCount: 0 }),
        );
        button(catalogRoot(harness), '.product-catalog__open').click();
        await vi.waitFor(() => {
            expect(deletion.observed).toBe(true);
        });

        deletion.next();
        await waitForCatalogAsync(harness, COFFEE_ITEM.name);
        expect(products.deleteById).toHaveBeenCalledExactlyOnceWith(RECENT_ITEM.id);
        expect(catalogRoot(harness).textContent).not.toContain(RECENT_ITEM.name);
        expect(showError).not.toHaveBeenCalled();
    });
});

it('ignores a deletion failure delivered while the router leaves the catalog', async () => {
    const { openDialog, products, showError } = configureCatalog();
    const deletion = new Subject<void>();
    products.deleteById.mockReturnValueOnce(deletion);
    openDialog.mockReturnValueOnce({ afterClosed: () => of(new ProductDetailActionResult(RECENT_ITEM.id, 'Delete')) });
    const harness = await RouterTestingHarness.create('/products');
    const catalog = catalogRoot(harness);
    button(catalog, '.product-catalog__open').click();
    await vi.waitFor(() => {
        expect(products.deleteById).toHaveBeenCalledExactlyOnceWith(RECENT_ITEM.id);
        expect(deletion.observed).toBe(true);
    });

    const router = TestBed.inject(Router);
    const responseDelivered = firstValueFrom(
        router.events.pipe(
            filter(event => event instanceof GuardsCheckEnd && event.urlAfterRedirects === '/other' && event.shouldActivate),
            tap(() => {
                expect(harness.routeNativeElement).toBe(catalog);
                expect(deletion.observed).toBe(true);
                deletion.error(new Error('Product could not be deleted'));
            }),
        ),
    );
    await harness.navigateByUrl('/other');
    await responseDelivered;
    await harness.fixture.whenStable();

    expect(catalogRoot(harness).textContent).toContain('Other page');
    expect(router.url).toBe('/other');
    expect(showError).not.toHaveBeenCalled();
    expect(products.queryOverview).toHaveBeenCalledOnce();
});

describe('Creating a product from the catalog', () => {
    it('carries a pending search into the editor when create is pressed before the debounce', async () => {
        const { navigateToAdd } = configureCatalog();
        const harness = await RouterTestingHarness.create('/products?onlyMine=true&search=olive');
        await waitForCatalogAsync(harness, CATALOG_ITEM.name);
        const input = searchInput(harness);
        input.value = '  Oat drink  ';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        button(catalogRoot(harness), '[data-tour-id="product-list-actions"] button').click();
        expect(navigateToAdd).toHaveBeenCalledExactlyOnceWith({
            state: { initialName: 'Oat drink' },
            queryParams: { search: 'Oat drink', page: null },
        });
    });

    it.each([
        {
            empty: false,
            source: 'header',
            selector: '[data-tour-id="product-list-actions"] button',
            label: 'PRODUCT_LIST.CREATE_PRODUCT',
        },
        {
            empty: true,
            source: 'empty state',
            selector: 'fd-product-list-empty-state button',
            label: 'PRODUCT_LIST.ADD_FIRST_PRODUCT_BUTTON',
        },
    ])('opens the shipped product editor from the $source action', async ({ empty, selector, label }) => {
        const { products, navigateToAdd } = configureCatalog();
        if (empty) {
            products.queryOverview.mockReturnValueOnce(
                of({ allProducts: page([]), recentItems: [], favoriteItems: [], favoriteTotalCount: 0 }),
            );
        }
        const router = TestBed.inject(Router);
        navigateToAdd.mockImplementation(async () => {
            await router.navigateByUrl('/products/add');
        });
        const harness = await RouterTestingHarness.create('/products');
        const trigger = button(catalogRoot(harness), selector);
        expect(trigger.textContent).toContain(label);

        const opened = firstValueFrom(
            router.events.pipe(filter(event => event instanceof NavigationEnd && event.urlAfterRedirects === '/products/add')),
        );
        trigger.click();
        expect(navigateToAdd).toHaveBeenCalledExactlyOnceWith();
        await vi.dynamicImportSettled();
        await opened;
        harness.detectChanges();

        expect(router.url).toBe('/products/add');
        expect(catalogRoot(harness).querySelector('fd-product-add')).not.toBeNull();
        expect(products.deleteById).not.toHaveBeenCalled();
    });
});

describe('Catalog scope and repeat portions', () => {
    it('refreshes favorites when an earlier add finishes after the user switches tabs', async () => {
        const { products, addFavorite } = configureCatalog();
        const pending = new Subject<FavoriteProduct>();
        addFavorite.mockReturnValue(pending);
        const harness = await RouterTestingHarness.create('/products');
        await waitForCatalogAsync(harness, CATALOG_ITEM.name);
        button(catalogRoot(harness), '.product-catalog__favorite button').click();
        products.queryOverview.mockReturnValueOnce(
            of({
                allProducts: page([COFFEE_ITEM]),
                favoriteItems: [],
                recentItems: [],
                favoriteTotalCount: 1,
            }),
        );
        button(catalogRoot(harness), 'button[value="favorites"]').click();
        await waitForCatalogAsync(harness, COFFEE_ITEM.name);
        pending.next(favoriteFor(CATALOG_ITEM));
        pending.complete();
        await waitForCatalogAsync(harness, CATALOG_ITEM.name);
        expect(products.queryOverview.mock.lastCall?.[0].favoritesOnly).toBe(true);
    });

    it('keeps the search while switching from saved to personal products without external results', async () => {
        const { products, lookup } = configureCatalog();
        const harness = await RouterTestingHarness.create('/products?search=oat&favoritesOnly=true');
        await waitForCatalogAsync(harness, CATALOG_ITEM.name);
        expect(products.queryOverview.mock.lastCall?.[0]).toMatchObject({
            favoritesOnly: true,
            repeatPortionsOnly: true,
            filters: { search: 'oat' },
        });
        button(catalogRoot(harness), 'button[value="mine"]').click();
        await vi.waitFor(() => {
            expect(products.query).toHaveBeenCalledOnce();
        });
        const router = TestBed.inject(Router);
        expect(router.parseUrl(router.url).queryParams).toEqual({ search: 'oat', onlyMine: 'true' });
        await harness.navigateByUrl('/products?search=oat&hasImage=true');
        await waitForCatalogAsync(harness, CATALOG_ITEM.name);
        expect(lookup).not.toHaveBeenCalled();
    });

    it('refreshes the portion history after saving a meal on the open catalog', async () => {
        const { products } = configureCatalog();
        const harness = await RouterTestingHarness.create('/products');
        await waitForCatalogAsync(harness, RECENT_ITEM.name);
        products.queryOverview.mockReturnValueOnce(
            of({
                allProducts: page([CATALOG_ITEM]),
                recentItems: [{ ...RECENT_ITEM, name: 'Fresh serving' }],
                favoriteTotalCount: 0,
                favoriteItems: [],
            }),
        );
        TestBed.inject(NutritionDataInvalidationService).reportMealMutation();
        await waitForCatalogAsync(harness, 'Fresh serving');
        expect(catalogRoot(harness).textContent).not.toContain(RECENT_ITEM.name);
    });
});

describe('Catalog external suggestions', () => {
    it('does not show an empty state alongside external results', async () => {
        const { products, lookup } = configureCatalog();
        products.queryOverview.mockReturnValueOnce(
            of({ allProducts: page([]), recentItems: [], favoriteItems: [], favoriteTotalCount: 0 }),
        );
        lookup.mockReturnValue(of([{ barcode: SCANNED_BARCODE, name: 'Oat flakes' }]));
        const harness = await RouterTestingHarness.create('/products?search=oat');
        await waitForCatalogAsync(harness, 'Oat flakes');
        expect(catalogRoot(harness).querySelector('fd-product-list-empty-state')).toBeNull();
    });

    it('keeps the same external query mounted while the catalog changes page', async () => {
        const { products, lookup } = configureCatalog();
        const suggestion = { barcode: SCANNED_BARCODE, name: 'Oat flakes' };
        lookup.mockReturnValue(of([suggestion]));
        products.queryOverview.mockReturnValueOnce(
            of({ allProducts: page([CATALOG_ITEM], 1, LAST_AVAILABLE_PAGE), recentItems: [], favoriteItems: [], favoriteTotalCount: 0 }),
        );
        products.query.mockReturnValueOnce(of(page([COFFEE_ITEM], LAST_AVAILABLE_PAGE, LAST_AVAILABLE_PAGE)));
        const harness = await RouterTestingHarness.create('/products?search=oat');
        await waitForCatalogAsync(harness, suggestion.name);

        await harness.navigateByUrl(`/products?search=oat&page=${LAST_AVAILABLE_PAGE}`);
        await waitForCatalogAsync(harness, COFFEE_ITEM.name);

        expect(lookup).toHaveBeenCalledOnce();
        expect(catalogRoot(harness).textContent).toContain(suggestion.name);
    });

    it('retries a failed external search without reloading the product catalog', async () => {
        const { products, lookup } = configureCatalog();
        const suggestion = { barcode: SCANNED_BARCODE, name: 'Oat flakes' };
        lookup
            .mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.ServiceUnavailable })))
            .mockReturnValueOnce(of([suggestion]));
        const harness = await RouterTestingHarness.create('/products?search=oat');
        await waitForCatalogAsync(harness, CATALOG_ITEM.name);
        const host = catalogRoot(harness);
        const alert = host.querySelector('fd-product-list-off-section [role="alert"]');
        expect(alert).not.toBeNull();
        expect(alert?.textContent).toContain('ERRORS.LOAD_FAILED_MESSAGE');

        button(host, 'fd-product-list-off-section [role="alert"] button').click();
        await waitForCatalogAsync(harness, suggestion.name);

        expect(host.querySelector('fd-product-list-off-section [role="alert"]')).toBeNull();
        expect(lookup.mock.calls.map(([search]) => search)).toEqual(['oat', 'oat']);
        expect(products.queryOverview).toHaveBeenCalledOnce();
        expect(products.query).not.toHaveBeenCalled();
        expect(host.textContent).toContain(CATALOG_ITEM.name);
    });

    it('passes the selected Open Food Facts result to the normal create-product route', async () => {
        const { lookup, navigateToAdd } = configureCatalog();
        const suggestion = { barcode: '5000112637922', name: 'Oat flakes', brand: 'Example', caloriesPer100G: 380 };
        lookup.mockReturnValueOnce(of([suggestion]));
        const harness = await RouterTestingHarness.create('/products?search=oat');
        await waitForCatalogAsync(harness, suggestion.name);

        button(catalogRoot(harness), '.product-list__off-card').click();

        expect(navigateToAdd).toHaveBeenCalledExactlyOnceWith({ state: { barcode: suggestion.barcode, offProduct: suggestion } });
    });
});

describe('Product dialog actions', () => {
    it('opens the current favorites picker from the catalog’s favorites button', async () => {
        const { openDialog } = configureCatalog();
        const harness = await RouterTestingHarness.create('/products');
        button(catalogRoot(harness), '.product-list__favorites-trigger button').click();

        expect(openDialog).toHaveBeenCalledExactlyOnceWith(ProductFavoritesPickerComponent, expect.objectContaining({ size: 'md' }));
    });

    it('releases a pending product detail result when the catalog route is left', async () => {
        const { openDialog, navigateToEdit } = configureCatalog();
        const closed = new Subject<ProductDetailActionResult>();
        const close = vi.fn<() => void>();
        openDialog.mockReturnValueOnce({ afterClosed: () => closed, close });
        const harness = await RouterTestingHarness.create('/products');
        button(catalogRoot(harness), '.product-catalog__open').click();
        await vi.waitFor(() => {
            expect(openDialog).toHaveBeenCalledOnce();
            expect(closed.observed).toBe(true);
        });

        await harness.navigateByUrl('/other');
        const listenerSurvived = closed.observed;
        closed.next(new ProductDetailActionResult(RECENT_ITEM.id, 'Edit'));
        await harness.fixture.whenStable();

        expect(navigateToEdit).not.toHaveBeenCalled();
        expect(listenerSurvived).toBe(false);
        expect(close).toHaveBeenCalledOnce();
        expect(catalogRoot(harness).textContent).toContain('Other page');
    });

    it('abandons an open request when the catalog is destroyed before the detail component loads', async () => {
        const { openDialog, navigateToEdit } = configureCatalog();
        const harness = await RouterTestingHarness.create('/products');
        button(catalogRoot(harness), '.product-catalog__open').click();
        harness.fixture.destroy();
        await import('./components/detail/product-detail/product-detail');
        await waitForAsyncTasksAsync();

        expect(openDialog).not.toHaveBeenCalled();
        expect(navigateToEdit).not.toHaveBeenCalled();
    });
});

describe('Catalog product gallery details', () => {
    const cover = 'https://images.example.test/product-cover.png';
    const side = 'https://images.example.test/product-side.png';

    it.each([
        { description: 'a legacy cover without a gallery', images: undefined, thumbnails: [], finalCover: cover },
        {
            description: 'a gallery that repeats its main cover',
            images: [
                { imageAssetId: null, imageUrl: cover },
                { imageAssetId: null, imageUrl: side },
            ],
            thumbnails: [cover, side],
            finalCover: side,
        },
    ])('opens readonly details with $description', async ({ images, thumbnails, finalCover }) => {
        const { products, navigateToEdit } = configureRealCatalogDialogs();
        const product: Product = {
            ...RECENT_ITEM,
            productType: undefined,
            imageUrl: cover,
            images,
            isOwnedByCurrentUser: false,
            visibility: ProductVisibility.Public,
        };
        products.getById.mockReturnValueOnce(of(product));
        products.queryOverview.mockReturnValueOnce(
            of({ allProducts: page([product]), recentItems: [product], favoriteItems: [], favoriteTotalCount: 0 }),
        );
        const harness = await RouterTestingHarness.create('/products');
        button(catalogRoot(harness), '.product-catalog__open').click();
        const detail = await vi.waitFor(() => {
            const opened = document.querySelector('fd-product-detail');
            if (!(opened instanceof HTMLElement)) {
                throw new Error('Expected the opened product details');
            }
            return opened;
        });
        const gallery = detail.querySelector('.chooser fd-public-product-gallery');
        if (gallery === null) {
            throw new Error('Expected a photo gallery for the selected product');
        }

        expect(detail.querySelector('h2')?.textContent).toContain(product.name);
        expect(products.getById).toHaveBeenCalledExactlyOnceWith(product.id);
        expect(detail.textContent).not.toContain('PRODUCT_DETAIL.EDIT_BUTTON');
        expect(detail.textContent).not.toContain('PRODUCT_DETAIL.DELETE_BUTTON');
        expect(gallery.querySelector('.cover img')?.getAttribute('src')).toBe(cover);
        const choices = [...gallery.querySelectorAll<HTMLButtonElement>('.thumbnails button')];
        expect(choices.map(choice => choice.querySelector('img')?.getAttribute('src'))).toEqual(thumbnails);
        choices.at(-1)?.click();
        TestBed.tick();
        expect(gallery.querySelector('.cover img')?.getAttribute('src')).toBe(finalCover);

        button(detail, 'button[aria-label="COMMON.CLOSE"]').click();
        await vi.waitFor(() => {
            expect(document.querySelector('fd-product-detail')).toBeNull();
        });
        expect(TestBed.inject(Router).url).toBe('/products');
        expect(navigateToEdit).not.toHaveBeenCalled();
    });
});

describe('Product catalog owned dialogs on route departure', () => {
    it('closes the current product details and leaves an independent dialog open', async () => {
        const { navigateToEdit } = configureRealCatalogDialogs();
        const harness = await RouterTestingHarness.create('/products');
        button(catalogRoot(harness), '.product-catalog__open').click();
        const detail = await vi.waitFor(() => {
            const opened = document.querySelector('fd-product-detail');
            expect(opened?.querySelector('h2')?.textContent).toContain(CATALOG_ITEM.name);
            return opened;
        });
        const independent = TestBed.inject(FdUiDialogService).open(IndependentDialogComponent, { closeOnNavigation: false });

        await harness.navigateByUrl('/other', OtherPageComponent);

        expect(catalogRoot(harness).textContent).toContain('Other page');
        expect(detail?.isConnected).toBe(false);
        expect(document.querySelector('fd-product-detail')).toBeNull();
        expect(document.querySelector('fd-test-independent-dialog')?.textContent).toContain('Independent dialog');
        expect(navigateToEdit).not.toHaveBeenCalled();
        independent.close();
    });

    it('closes the scanner and stops camera tracks granted after leaving the catalog', async () => {
        const { products } = configureRealCatalogDialogs();
        const browserWindow = TestBed.inject(BrowserWindowService);
        const camera = new Subject<MediaStream>();
        const stopTrack = vi.fn<MediaStreamTrack['stop']>();
        const stream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
        vi.spyOn(browserWindow, 'createBarcodeDetector').mockReturnValue({ detect: vi.fn() });
        const requestCamera = vi.spyOn(browserWindow, 'getUserMediaAsync').mockReturnValue(firstValueFrom(camera));
        const harness = await RouterTestingHarness.create('/products');
        button(catalogRoot(harness), 'button[aria-label="PRODUCT_LIST.SCAN_BARCODE"]').click();
        TestBed.tick();
        expect(document.querySelector('fd-barcode-scanner')).not.toBeNull();
        expect(requestCamera).toHaveBeenCalledExactlyOnceWith({ video: { facingMode: 'environment' } });

        await harness.navigateByUrl('/other', OtherPageComponent);

        expect(catalogRoot(harness).textContent).toContain('Other page');
        expect(document.querySelector('fd-barcode-scanner')).toBeNull();
        camera.next(stream);
        camera.complete();
        await vi.waitFor(() => {
            expect(stopTrack).toHaveBeenCalledOnce();
        });
        expect(products.query).not.toHaveBeenCalled();
    });
});

describe('Product picker catalog load recovery', () => {
    it('offers retry after an initial failure and shows the empty state only after a successful response', () => {
        const { products, closePicker } = configureCatalog();
        products.queryOverview
            .mockReturnValueOnce(throwError(() => new Error('Catalog unavailable')))
            .mockReturnValueOnce(of({ allProducts: page([]), recentItems: [], favoriteItems: [], favoriteTotalCount: 0 }));
        const fixture = TestBed.createComponent(ProductListDialogComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('fd-error-state [role="alert"]')).not.toBeNull();
        expect(host.textContent).toContain('ERRORS.LOAD_FAILED_TITLE');
        expect(host.querySelector('.product-select__no-results')).toBeNull();

        button(host, 'fd-error-state button').click();
        fixture.detectChanges();
        expect(products.queryOverview.mock.calls.map(([query]) => query.page)).toEqual([1, 1]);
        expect(products.query).not.toHaveBeenCalled();
        expect(host.querySelector('fd-error-state')).toBeNull();
        expect(host.querySelector('.product-select__no-results')?.textContent).toContain('PRODUCT_LIST.NO_PRODUCTS_FOUND');
        expect(closePicker).not.toHaveBeenCalled();
    });

    it('retries page one with the chosen filters after a failed change from a later picker page', () => {
        const { products, closePicker } = configureRealCatalogDialogs();
        const fruit = { ...makeProduct('apples', 'Apples'), productType: ProductType.Fruit };
        products.queryOverview.mockReturnValueOnce(
            of({
                allProducts: page([CATALOG_ITEM], 1, LAST_AVAILABLE_PAGE),
                recentItems: [],
                favoriteItems: [],
                favoriteTotalCount: 0,
            }),
        );
        products.query
            .mockReturnValueOnce(of(page([COFFEE_ITEM], LAST_AVAILABLE_PAGE, LAST_AVAILABLE_PAGE)))
            .mockReturnValueOnce(throwError(() => new Error('Filtered catalog unavailable')))
            .mockReturnValueOnce(of(page([fruit])));
        const fixture = TestBed.createComponent(ProductListDialogComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const pagination = host.querySelector('fd-ui-pagination');
        if (!(pagination instanceof HTMLElement)) {
            throw new Error('Expected pagination in the product picker');
        }
        dialogButton(pagination, String(LAST_AVAILABLE_PAGE)).click();
        fixture.detectChanges();
        expect(host.textContent).toContain(COFFEE_ITEM.name);

        button(host, '.product-select__filter-button button').click();
        TestBed.tick();
        const filters = document.querySelector('fd-product-list-filters-dialog');
        if (!(filters instanceof HTMLElement)) {
            throw new Error('Expected the product picker filter dialog');
        }
        button(filters, 'button[aria-label="PRODUCT_MANAGE.PRODUCT_TYPE_OPTIONS.FRUIT"]').click();
        dialogButton(filters, 'PRODUCT_LIST.FILTER_APPLY_BUTTON').click();
        fixture.detectChanges();
        expect(host.querySelector('fd-error-state [role="alert"]')).not.toBeNull();
        expect(host.textContent).toContain('ERRORS.LOAD_FAILED_TITLE');
        expect(host.querySelector('.product-select__item button')).toBeNull();
        expect(host.querySelector('.product-select__filter-count')?.textContent.trim()).toBe('1');

        button(host, 'fd-error-state button').click();
        fixture.detectChanges();
        expect(products.query.mock.calls.map(([pageNumber, , queryFilters]) => [pageNumber, queryFilters?.productTypes ?? []])).toEqual([
            [LAST_AVAILABLE_PAGE, []],
            [1, [ProductType.Fruit]],
            [1, [ProductType.Fruit]],
        ]);
        expect(host.querySelector('fd-error-state')).toBeNull();
        expect(host.textContent).toContain(fruit.name);
        button(host, '.product-select__item button').click();
        expect(closePicker).toHaveBeenCalledExactlyOnceWith(fruit);
    });
});

describe('Rendered product selection', () => {
    it('selects an existing product through the rendered picker row', () => {
        const { closePicker } = configureCatalog();
        const picker = TestBed.createComponent(ProductListDialogComponent);
        picker.detectChanges();

        button(picker.nativeElement as HTMLElement, '.product-select__item button').click();

        expect(closePicker).toHaveBeenCalledExactlyOnceWith(CATALOG_ITEM);
    });

    it('shows the new last page when the requested picker page no longer exists', () => {
        const { products, closePicker } = configureCatalog();
        products.queryOverview.mockReturnValueOnce(
            of({
                allProducts: page([CATALOG_ITEM], 1, REQUESTED_PAGE),
                recentItems: [],
                favoriteItems: [],
                favoriteTotalCount: 0,
            }),
        );
        products.query
            .mockReturnValueOnce(of(page([], REQUESTED_PAGE, LAST_AVAILABLE_PAGE)))
            .mockReturnValueOnce(of(page([COFFEE_ITEM], LAST_AVAILABLE_PAGE, LAST_AVAILABLE_PAGE)));
        const picker = TestBed.createComponent(ProductListDialogComponent);
        picker.detectChanges();
        const host = picker.nativeElement as HTMLElement;
        const pagination = host.querySelector('fd-ui-pagination');
        if (!(pagination instanceof HTMLElement)) {
            throw new Error('Expected catalog picker pagination');
        }
        dialogButton(pagination, String(REQUESTED_PAGE)).click();
        picker.detectChanges();

        expect(products.query.mock.calls.map(([number]) => number)).toEqual([REQUESTED_PAGE, LAST_AVAILABLE_PAGE]);
        expect(host.querySelector('fd-ui-pagination button[aria-current="page"]')?.textContent.trim()).toBe(String(LAST_AVAILABLE_PAGE));
        button(host, '.product-select__item button').click();
        expect(closePicker).toHaveBeenCalledExactlyOnceWith(COFFEE_ITEM);
    });

    it('selects a newly created product while its parent picker is still open', () => {
        const { closePicker, openDialog } = configureCatalog();
        const closed = new Subject<Product>();
        openDialog.mockReturnValueOnce({ afterClosed: () => closed });
        const picker = TestBed.createComponent(ProductListDialogComponent);
        picker.detectChanges();
        button(picker.nativeElement as HTMLElement, '.product-select__footer button').click();

        closed.next(COFFEE_ITEM);

        expect(closePicker).toHaveBeenCalledExactlyOnceWith(COFFEE_ITEM);
        expect(closed.observed).toBe(false);
    });

    it('does not select a newly created item after its original picker has closed', () => {
        const { closePicker, openDialog } = configureCatalog();
        const closed = new Subject<Product>();
        const closeEditor = vi.fn();
        openDialog.mockReturnValueOnce({ afterClosed: () => closed, close: closeEditor });
        const picker = TestBed.createComponent(ProductListDialogComponent);
        picker.detectChanges();
        button(picker.nativeElement as HTMLElement, '.product-select__footer button').click();
        expect(openDialog).toHaveBeenCalledExactlyOnceWith(ProductAddDialogComponent, expect.objectContaining({ preset: 'fullscreen' }));
        expect(closed.observed).toBe(true);

        picker.destroy();
        const listenerSurvived = closed.observed;
        closed.next(COFFEE_ITEM);

        expect(closePicker).not.toHaveBeenCalled();
        expect(listenerSurvived).toBe(false);
        expect(closeEditor).toHaveBeenCalledExactlyOnceWith();
    });
});

describe('Nested product creation owned by the catalogue picker', () => {
    it('closes the open creation editor when its picker is closed and leaves another overlay open', async () => {
        configureRealCatalogDialogs();
        const dialogs = TestBed.inject(FdUiDialogService);
        const picker = dialogs.open<ProductListDialogComponent, undefined, Product | null>(ProductListDialogComponent, { preset: 'list' });
        TestBed.tick();
        const pickerElement = document.querySelector('fd-product-list-dialog');
        if (!(pickerElement instanceof HTMLElement)) {
            throw new Error('Expected the native product picker');
        }

        button(pickerElement, '.product-select__footer button').click();
        TestBed.tick();
        const editor = document.querySelector('fd-product-add-dialog');
        if (!(editor instanceof HTMLElement)) {
            throw new Error('Expected the nested product editor');
        }
        expect(editor.querySelector('fd-product-manage-form')).not.toBeNull();
        expect(editor.isConnected).toBe(true);
        const independent = dialogs.open(IndependentDialogComponent, { closeOnNavigation: false });

        picker.close();

        expect(pickerElement.isConnected).toBe(false);
        await vi.waitFor(() => {
            expect(editor.isConnected).toBe(false);
        });
        expect(document.querySelector('fd-test-independent-dialog')?.textContent).toContain('Independent dialog');
        independent.close();
    });
});

describe('Product editor legacy cover on the real route', () => {
    beforeAll(async () => {
        await import('./pages/manage/product-edit/product-edit');
    });

    it('keeps a legacy URL-only cover when saving an unrelated product edit on the real route', async () => {
        TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
        TestBed.overrideProvider(ProductService, { useFactory: () => new ProductService() });
        const success = vi.fn<FdUiToastService['success']>();
        TestBed.overrideProvider(FdUiToastService, { useValue: { success, error: vi.fn<FdUiToastService['error']>() } });
        const { navigateToProducts } = configureRealCatalogDialogs();
        navigateToProducts.mockResolvedValue(undefined);
        const http = TestBed.inject(HttpTestingController);
        onTestFinished(() => {
            http.verify();
        });
        const productId = 'be88a541-baa1-4731-9b17-a45da75d6fb3';
        const legacyCover = 'https://images.example.test/external-olive-oil.jpg';
        const loaded = {
            ...editableProductResponse(productId, 'Imported olive oil'),
            imageUrl: legacyCover,
            imageAssetId: null,
            images: [],
        } satisfies ProductHttpResponse;
        const endpoint = `${environment.apiUrls.products}/${productId}`;
        const opening = RouterTestingHarness.create(`/products/${productId}/edit`);
        const read = await vi.waitFor(() => http.expectOne({ method: 'GET', url: endpoint }));
        read.flush(loaded);
        const harness = await opening;
        const editor = catalogRoot(harness);
        expect(editor.querySelector('fd-image-gallery-editor img')?.getAttribute('src')).toBe(legacyCover);
        const updatedDescription = 'Use this oil for roasting';
        enterProductDescription(editor, updatedDescription);
        harness.detectChanges();
        const submit = button(editor, 'button[type="submit"]');
        expect(submit.disabled).toBe(false);
        submit.click();

        const update = await vi.waitFor(() => http.expectOne({ method: 'PATCH', url: endpoint }));
        expect(update.request.body).toStrictEqual({ expectedRevision: loaded.revision, description: updatedDescription });
        update.flush({
            ...loaded,
            description: updatedDescription,
            images: [{ imageAssetId: null, imageUrl: legacyCover }],
        } satisfies ProductHttpResponse);
        await vi.waitFor(() => {
            expect(navigateToProducts).toHaveBeenCalledOnce();
        });
        harness.detectChanges();
        expect(success).toHaveBeenCalledWith('PRODUCT_DETAIL.EDIT_SUCCESS');
        expect(editor.querySelector('fd-image-gallery-editor img')?.getAttribute('src')).toBe(legacyCover);
    });
});

describe('Product editor gallery ownership across browser history', () => {
    const olderId = '29ae0147-6993-4dfa-b016-50180ea1d821';
    const newerId = '29ae0147-6993-4dfa-b016-50180ea1d822';
    const legacyCover = 'https://images.example.test/legacy-vinegar.jpg';
    const newerPhotos = [
        { imageAssetId: '0738dc5a-1ce7-45bb-bbda-d8f250296b11', imageUrl: 'https://images.example.test/oil-front.jpg' },
        { imageAssetId: '0738dc5a-1ce7-45bb-bbda-d8f250296b12', imageUrl: 'https://images.example.test/oil-back.jpg' },
    ];

    it.each([
        { kind: 'empty gallery', cover: null },
        { kind: 'URL-only cover', cover: legacyCover },
    ])('keeps the older product’s $kind when history skips the catalogue', async ({ cover }) => {
        const { http, navigateToProducts, success } = configureProductEditorHistory();
        const older = {
            ...editableProductResponse(olderId, 'Rice vinegar'),
            imageUrl: cover,
            imageAssetId: null,
            images: cover === null ? [] : [{ imageAssetId: null, imageUrl: cover }],
        } satisfies ProductHttpResponse;
        const newer = {
            ...editableProductResponse(newerId, 'Toasted sesame oil'),
            ...newerPhotos[0],
            images: newerPhotos,
        } satisfies ProductHttpResponse;
        const router = TestBed.inject(Router);
        router.setUpLocationChangeListener();
        const olderUrl = `/products/${olderId}/edit`;
        const olderEndpoint = `${environment.apiUrls.products}/${olderId}`;
        const opening = RouterTestingHarness.create(olderUrl);
        const initialRead = await waitForProductEditReadAsync(http, olderId);
        initialRead.flush(older);
        const harness = await opening;
        const expectedImages = cover === null ? [] : [cover];
        expect(productEditorGalleryUrls(catalogRoot(harness))).toEqual(expectedImages);
        button(catalogRoot(harness), '.product-manage__cancel-button button').click();
        await vi.waitFor(() => {
            expect(router.url).toBe('/products');
        });
        const openingNewer = harness.navigateByUrl(`/products/${newerId}/edit`);
        const newerRead = await waitForProductEditReadAsync(http, newerId);
        newerRead.flush(newer);
        await openingNewer;
        const editor = catalogRoot(harness).querySelector('fd-product-manage-form');
        expect(productEditorGalleryUrls(catalogRoot(harness))).toEqual(newerPhotos.map(photo => photo.imageUrl));

        const returned = firstValueFrom(
            router.events.pipe(filter(event => event instanceof NavigationEnd && event.urlAfterRedirects === olderUrl)),
        );
        const historyEntriesToOlderEditor = -2;
        TestBed.inject(Location).historyGo(historyEntriesToOlderEditor);
        const olderRead = await waitForProductEditReadAsync(http, olderId);
        olderRead.flush(older);
        await returned;
        harness.detectChanges();
        const host = catalogRoot(harness);
        expect(host.querySelector('fd-product-manage-form')).toBe(editor);
        expect(productEditorGalleryUrls(host)).toEqual(expectedImages);
        const updatedDescription = 'Use this vinegar in salad dressing';
        enterProductDescription(host, updatedDescription);
        harness.detectChanges();
        const submit = button(host, 'button[type="submit"]');
        expect(submit.disabled).toBe(false);
        navigateToProducts.mockResolvedValue(undefined);
        submit.click();

        const update = await vi.waitFor(() => http.expectOne({ method: 'PATCH', url: olderEndpoint }));
        expect(update.request.body).toStrictEqual({ expectedRevision: older.revision, description: updatedDescription });
        update.flush({ ...older, description: updatedDescription });
        await vi.waitFor(() => {
            expect(navigateToProducts).toHaveBeenCalledTimes(2);
            expect(success).toHaveBeenCalledWith('PRODUCT_DETAIL.EDIT_SUCCESS');
        });
        harness.detectChanges();
        expect(productEditorGalleryUrls(host)).toEqual(expectedImages);
    });
});

function configureProductEditorHistory(): Pick<CatalogFixture, 'navigateToProducts'> & {
    http: HttpTestingController;
    success: Mock<FdUiToastService['success']>;
} {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    TestBed.overrideProvider(ProductService, { useFactory: () => new ProductService() });
    const success = vi.fn<FdUiToastService['success']>();
    TestBed.overrideProvider(FdUiToastService, { useValue: { success, error: vi.fn<FdUiToastService['error']>() } });
    const { navigateToProducts } = configureRealCatalogDialogs();
    vi.spyOn(TestBed.inject(ProductService), 'queryOverview').mockReturnValue(
        of({ allProducts: page([]), recentItems: [], favoriteItems: [], favoriteTotalCount: 0 }),
    );
    const http = TestBed.inject(HttpTestingController);
    onTestFinished(() => {
        http.verify();
    });
    return { http, navigateToProducts, success };
}

function editableProductResponse(id: string, name: string): ProductHttpResponse {
    return {
        ...makeProduct(id, name),
        productType: ProductType.Other,
        createdAt: '2026-05-01T00:00:00Z',
        usageCount: 0,
        revision: `revision-${id}`,
    };
}

function enterProductDescription(host: HTMLElement, value: string): void {
    const details = host.querySelector('fd-product-basic-info details');
    if (!(details instanceof HTMLDetailsElement)) {
        throw new Error('Expected the additional product fields');
    }
    if (!details.open) {
        details.querySelector('summary')?.click();
    }
    expect(details.open).toBe(true);
    const description = Array.from(details.querySelectorAll('label')).find(
        label => label.textContent.trim() === 'PRODUCT_MANAGE.DESCRIPTION',
    )?.control;
    if (!(description instanceof HTMLTextAreaElement)) {
        throw new Error('Expected the editable product description');
    }
    description.value = value;
    description.dispatchEvent(new Event('input', { bubbles: true }));
}

async function waitForProductEditReadAsync(http: HttpTestingController, id: string): Promise<TestRequest> {
    return vi.waitFor(() => http.expectOne({ method: 'GET', url: `${environment.apiUrls.products}/${id}` }));
}

function productEditorGalleryUrls(host: HTMLElement): Array<string | null> {
    return Array.from(host.querySelectorAll('fd-image-gallery-editor .recognition-photos__preview img'), image =>
        image.getAttribute('src'),
    );
}

it('keeps a photo chosen while history is resolving out of the replacement product', async () => {
    const olderId = '20868daf-95ea-4202-b6f6-8842bcbe1b61';
    const newerId = '20868daf-95ea-4202-b6f6-8842bcbe1b62';
    const olderCover = { imageAssetId: '73ef62f3-4c3d-4e91-beb7-96550a1c1b61', imageUrl: 'https://images.example.test/vinegar.png' };
    const newerCover = { imageAssetId: '73ef62f3-4c3d-4e91-beb7-96550a1c1b62', imageUrl: 'https://images.example.test/oil.png' };
    const older = { ...editableProductResponse(olderId, 'Rice vinegar'), ...olderCover, images: [olderCover] };
    const newer = { ...editableProductResponse(newerId, 'Sesame oil'), ...newerCover, images: [newerCover] };
    const { http, navigateToProducts, success } = configureProductEditorHistory();
    const router = TestBed.inject(Router);
    router.setUpLocationChangeListener();
    const olderUrl = `/products/${olderId}/edit`;
    const newerUrl = `/products/${newerId}/edit`;
    const harness = await openProductGalleryHistoryAsync(http, router, { older, olderId, newer, newerId });
    const editor = catalogRoot(harness).querySelector('fd-product-manage-form');

    const admitted = firstValueFrom(
        router.events.pipe(
            filter((event): event is GuardsCheckEnd => event instanceof GuardsCheckEnd && event.urlAfterRedirects === olderUrl),
        ),
    );
    const returned = firstValueFrom(
        router.events.pipe(filter(event => event instanceof NavigationEnd && event.urlAfterRedirects === olderUrl)),
    );
    const historyEntriesToOlderEditor = -2;
    TestBed.inject(Location).historyGo(historyEntriesToOlderEditor);
    const olderRead = await waitForProductEditReadAsync(http, olderId);
    const admission = await admitted;
    expect(admission.shouldActivate).toBe(true);
    expect(router.url).toBe(newerUrl);
    harness.detectChanges();
    expect(productEditorGalleryUrls(catalogRoot(harness))).toEqual([newerCover.imageUrl]);
    const oldPhoto = await chooseHeldProductPhotoAsync(http, catalogRoot(harness), 'oil-label');

    olderRead.flush(older);
    await returned;
    harness.detectChanges();
    const host = catalogRoot(harness);
    expect(host.querySelector('fd-product-manage-form')).toBe(editor);
    expect(productEditorGalleryUrls(host)).toEqual([olderCover.imageUrl]);
    const cancelled = oldPhoto.confirmation.cancelled;
    if (!cancelled) {
        oldPhoto.confirmation.flush({ assetId: oldPhoto.assetId, fileUrl: oldPhoto.fileUrl });
    }
    const submit = button(host, 'button[type="submit"]');
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(submit.disabled).toBe(false);
    });
    const displayedAfterOldResponse = productEditorGalleryUrls(host);
    const freshPhoto = await chooseHeldProductPhotoAsync(http, host, 'vinegar-label');
    freshPhoto.confirmation.flush({ assetId: freshPhoto.assetId, fileUrl: freshPhoto.fileUrl });
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(productEditorGalleryUrls(host)).toContain(freshPhoto.fileUrl);
        expect(submit.disabled).toBe(false);
    });
    navigateToProducts.mockResolvedValue(undefined);
    submit.click();
    const endpoint = `${environment.apiUrls.products}/${olderId}`;
    const update = await vi.waitFor(() => http.expectOne({ method: 'PATCH', url: endpoint }));
    expect(cancelled).toBe(true);
    expect(displayedAfterOldResponse).toEqual([olderCover.imageUrl]);
    expect(update.request.body).toStrictEqual({
        expectedRevision: older.revision,
        imageAssetIds: [olderCover.imageAssetId, freshPhoto.assetId],
    });
    update.flush({ ...older, images: [...older.images, { imageAssetId: freshPhoto.assetId, imageUrl: freshPhoto.fileUrl }] });
    await vi.waitFor(() => {
        expect(success).toHaveBeenCalledWith('PRODUCT_DETAIL.EDIT_SUCCESS');
    });
});

async function openProductGalleryHistoryAsync(
    http: HttpTestingController,
    router: Router,
    { older, olderId, newer, newerId }: { older: ProductHttpResponse; olderId: string; newer: ProductHttpResponse; newerId: string },
): Promise<RouterTestingHarness> {
    const opening = RouterTestingHarness.create(`/products/${olderId}/edit`);
    const initialRead = await waitForProductEditReadAsync(http, olderId);
    initialRead.flush(older);
    const harness = await opening;
    button(catalogRoot(harness), '.product-manage__cancel-button button').click();
    await vi.waitFor(() => {
        expect(router.url).toBe('/products');
    });
    const openingNewer = harness.navigateByUrl(`/products/${newerId}/edit`);
    const newerRead = await waitForProductEditReadAsync(http, newerId);
    newerRead.flush(newer);
    await openingNewer;
    return harness;
}

async function chooseHeldProductPhotoAsync(
    http: HttpTestingController,
    host: HTMLElement,
    kind: 'oil-label' | 'vinegar-label',
): Promise<{ confirmation: TestRequest; assetId: string; fileUrl: string }> {
    const picker = host.querySelector<HTMLInputElement>('fd-image-gallery-editor input[type="file"]');
    if (picker === null) {
        throw new Error('Expected the native gallery file input');
    }
    const trigger = button(host, 'fd-image-gallery-editor .recognition-photos__empty button');
    expect(trigger.disabled).toBe(false);
    expect(trigger.closest('[inert]')).toBeNull();
    expect(picker.disabled).toBe(false);
    const openedPicker = vi.fn();
    picker.addEventListener('click', openedPicker, { once: true });
    trigger.click();
    expect(openedPicker).toHaveBeenCalledOnce();

    const decoded = document.createElement('img');
    Object.defineProperties(decoded, { naturalWidth: { value: 1 }, naturalHeight: { value: 1 } });
    vi.stubGlobal('Image', function createDecodedImage(): HTMLImageElement {
        return decoded;
    });
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce(`blob:${kind}`);
    onTestFinished(() => {
        createUrl.mockRestore();
    });
    const png = atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB5cAAAAASUVORK5CYII=');
    const file = new File([Uint8Array.from(png, byte => byte.codePointAt(0) ?? 0)], `${kind}.png`, { type: 'image/png' });
    Object.defineProperty(picker, 'files', { configurable: true, value: [file] });
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    decoded.dispatchEvent(new Event('load'));

    const assetId = kind === 'oil-label' ? '26eb1991-c5ab-46c2-b171-8d8b23044101' : '26eb1991-c5ab-46c2-b171-8d8b23044102';
    const fileUrl = `https://images.example.test/${file.name}`;
    const uploadUrl = `https://uploads.example.test/${file.name}?signature=${kind}`;
    const presign = await vi.waitFor(() =>
        http.expectOne(request => request.method === 'POST' && request.url.endsWith('/images/upload-url')),
    );
    expect(presign.request.body).toEqual({ fileName: file.name, contentType: file.type, fileSizeBytes: file.size });
    presign.flush({ assetId, uploadUrl, fileUrl, expiresAtUtc: '2026-11-23T10:00:00Z' });
    const upload = await vi.waitFor(() => http.expectOne({ method: 'PUT', url: uploadUrl }));
    expect(upload.request.body).toBe(file);
    upload.flush('');
    const confirmation = await vi.waitFor(() =>
        http.expectOne(request => request.method === 'POST' && request.url.endsWith(`/images/${assetId}/confirm`)),
    );
    return { confirmation, assetId, fileUrl };
}

describe('Product editor deletion on the real route', () => {
    it('returns to the product list after deleting the open product', async () => {
        const { harness, deletion, products, navigateToProducts } = await confirmEditorDeletionAsync();

        deletion.next();
        deletion.complete();

        await vi.waitFor(() => {
            expect(TestBed.inject(Router).url).toBe('/products');
            expect(catalogRoot(harness).querySelector('fd-product-edit')).toBeNull();
        });
        expect(products.deleteById).toHaveBeenCalledExactlyOnceWith(CATALOG_ITEM.id);
        expect(navigateToProducts).toHaveBeenCalledOnce();
    });

    it('keeps the newly opened page after deletion returns from the editor the user left', async () => {
        const { harness, deletion, navigateToProducts } = await confirmEditorDeletionAsync();

        await harness.navigateByUrl('/other');
        expect(catalogRoot(harness).textContent).toContain('Other page');
        deletion.next();
        deletion.complete();
        await waitForAsyncTasksAsync();
        await harness.fixture.whenStable();
        harness.detectChanges();

        expect(TestBed.inject(Router).url).toBe('/other');
        expect(catalogRoot(harness).textContent).toContain('Other page');
        expect(navigateToProducts).not.toHaveBeenCalled();
    });
});

async function confirmEditorDeletionAsync(): Promise<{
    harness: RouterTestingHarness;
    deletion: Subject<void>;
    products: ProductMocks;
    navigateToProducts: CatalogFixture['navigateToProducts'];
}> {
    const { products, navigateToProducts } = configureRealCatalogDialogs();
    const deletion = new Subject<void>();
    products.getById.mockReturnValueOnce(of({ ...CATALOG_ITEM, usageCount: 0 }));
    products.deleteById.mockReturnValueOnce(deletion);
    const harness = await RouterTestingHarness.create(`/products/${CATALOG_ITEM.id}/edit`);
    const remove = button(catalogRoot(harness), '.product-manage__delete-button button');
    expect(remove.disabled).toBe(false);
    remove.click();
    const dialog = await vi.waitFor(() => {
        harness.detectChanges();
        const rendered = document.querySelector('fd-confirm-delete-dialog');
        if (!(rendered instanceof HTMLElement)) {
            throw new Error('Expected the product editor deletion confirmation');
        }
        return rendered;
    });
    button(dialog, '.confirm-delete-dialog__footer fd-ui-button:last-child button').click();
    await vi.waitFor(() => {
        expect(deletion.observed).toBe(true);
    });
    return { harness, deletion, products, navigateToProducts };
}
