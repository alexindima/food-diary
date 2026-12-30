import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form } from '@angular/forms/signals';
import { provideRouter } from '@angular/router';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { EMPTY, type Observable, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { PagedData } from '../../../../shared/lib/paged-data.data';
import {
    type FavoriteProduct,
    MeasurementUnit,
    type Product,
    ProductType,
    ProductVisibility,
} from '../../../../shared/models/product.data';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { ProductPortionHistoryComponent } from '../../dialogs/product-portion-history/product-portion-history';
import { ProductListFacade } from '../../lib/list/product-list.facade';
import { ProductListRouteStateFacade } from '../../lib/list/product-list-route-state.facade';
import type { OpenFoodFactsProduct } from '../../models/open-food-facts.data';
import { ProductListPageComponent } from './product-list-page';

const PRODUCT_CALORIES = 120;
const PRODUCT_PROTEINS = 12;
const PRODUCT_FATS = 4;
const PRODUCT_CARBS = 8;
const QUALITY_SCORE_GREEN = 80;
const PAGE_SIZE = 10;

type EmptyState = 'favorites' | 'empty' | 'no-results';

describe('Product list actions and empty states', () => {
    it.each(['favorites', 'empty', 'no-results'] as const)('distinguishes %s when no product is displayed', state => {
        expect(setupComponent(state).component['emptyState']()).toBe(state);
    });
    it('forwards add and repeats only a confirmed history selection', () => {
        const { fixture, component, facade, dialogService } = setupComponent();
        const product = createProduct();
        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.product-catalog__add button')?.click();
        expect(facade.onAddToMeal).toHaveBeenCalledExactlyOnceWith(product);
        dialogService.open
            .mockReturnValueOnce({ afterClosed: () => of(undefined) })
            .mockReturnValueOnce({ afterClosed: () => of(product) });
        component['openHistory']();
        expect(facade.repeatPortion).not.toHaveBeenCalled();
        component['openHistory']();
        expect(facade.repeatPortion).toHaveBeenCalledExactlyOnceWith(product);
    });

    it('returns the specific portion chosen in history', () => {
        const product = createProduct({ lastPortionAmount: 75 });
        const close = vi.fn();
        TestBed.configureTestingModule({
            imports: [ProductPortionHistoryComponent],
            providers: [
                provideRouter([]),
                provideTranslateTesting(),
                { provide: FD_UI_DIALOG_DATA, useValue: [{ product }] },
                { provide: FdUiDialogRef, useValue: { close } },
            ],
        });
        const fixture = TestBed.createComponent(ProductPortionHistoryComponent);
        fixture.detectChanges();
        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.recent-products__item')?.click();
        expect(close).toHaveBeenCalledExactlyOnceWith(product);
    });
});

describe('ProductListPageComponent', () => {
    it.each([true, false])('opens the selected product and scrolls to the header only when deleted=%s', async deleted => {
        const { fixture, facade } = setupComponent();
        facade.handleProductDetailsAsync.mockResolvedValueOnce(deleted);
        const host = fixture.nativeElement as HTMLElement;
        const header = host.querySelector<HTMLElement>('fd-page-header');
        const open = host.querySelector<HTMLButtonElement>('.product-catalog__open');
        if (header === null || open === null) {
            throw new Error('Expected a product and its list header');
        }
        const scroll = vi.fn();
        header.scrollIntoView = scroll;
        open.click();
        await fixture.whenStable();
        expect(facade.handleProductDetailsAsync).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'product-1' }));
        expect(scroll).toHaveBeenCalledTimes(deleted ? 1 : 0);
    });
});

function setupComponent(empty?: EmptyState): {
    fixture: ComponentFixture<ProductListPageComponent>;
    component: ProductListPageComponent;
    facade: ProductListFacadeMock;
    dialogService: { open: ReturnType<typeof vi.fn> };
} {
    const facade = createProductListFacadeMock(empty);
    const dialogService = { open: vi.fn().mockReturnValue({ afterClosed: (): Observable<never> => EMPTY }) };
    facade.fdDialogService = dialogService;

    TestBed.configureTestingModule({
        imports: [ProductListPageComponent],
        providers: [provideRouter([]), provideTranslateTesting()],
    });
    TestBed.overrideComponent(ProductListPageComponent, {
        set: {
            providers: [
                ProductListRouteStateFacade,
                {
                    provide: ProductListFacade,
                    useFactory: (): ProductListFacadeMock => ({ ...facade, searchForm: form(facade.searchModel) }),
                },
            ],
        },
    });

    const fixture = TestBed.createComponent(ProductListPageComponent);
    fixture.detectChanges();

    return { fixture, component: fixture.componentInstance, facade, dialogService };
}

type ProductListFacadeMock = Omit<ProductListFacade, 'fdDialogService' | 'navigationService'> & {
    deleteProductAndReload: ReturnType<typeof vi.fn>;
    fdDialogService: { open: ReturnType<typeof vi.fn> };
    loadFavorites: ReturnType<typeof vi.fn>;
    navigationService: {
        navigateToProductEditAsync: ReturnType<typeof vi.fn>;
    };
    reloadCurrentPage: ReturnType<typeof vi.fn>;
    handleProductDetailsAsync: ReturnType<typeof vi.fn>;
};

function createProductListFacadeMock(empty?: EmptyState): ProductListFacadeMock {
    const searchModel = signal({
        search: null as string | null,
        onlyMine: false,
    });

    return {
        searchModel,
        productData: new PagedData<Product>(),
        favorites: signal<FavoriteProduct[]>([]),
        favoriteTotalCount: signal(0),
        favoriteLoadingIds: signal<ReadonlySet<string>>(new Set<string>()),
        errorKey: signal<string | null>(null),
        searchValue: signal<string | null>(null),
        onlyMineFilter: signal(false),
        isMobileView: signal(false),
        recentProductItems: signal([{ product: createProduct(), imageUrl: undefined }]),
        allProductItems: signal(empty === undefined ? [{ product: createProduct(), imageUrl: undefined }] : []),
        hasSearchValue: signal(false),
        repeatPortion: vi.fn(),
        scope: signal(empty === 'favorites' ? 'favorites' : 'all'),
        initialLoading: signal(false),
        hasVisibleProducts: signal(true),
        selectedProductTypes: signal([]),
        activeFilterCount: signal(0),
        activeFilterChips: signal([]),
        hasActiveFilters: signal(false),
        isEmptyState: signal(empty === 'empty'),
        allProductsSectionLabelKey: signal('PRODUCT_LIST.ALL_PRODUCTS'),
        isMobileSearchVisible: signal(false),
        offProducts: signal<OpenFoodFactsProduct[]>([]),
        offLoading: signal(false),
        offError: signal(false),
        pageSize: PAGE_SIZE,
        fdDialogService: { open: vi.fn() },
        navigationService: {
            navigateToProductEditAsync: vi.fn().mockResolvedValue(true),
        },
        currentPageIndex: 0,
        resolveImage: vi.fn(),
        retryLoad: vi.fn(),
        onPageChange: vi.fn(),
        onAddProductClick: vi.fn(),
        openBarcodeScanner: vi.fn(),
        toggleOnlyMine: vi.fn(),
        toggleMobileSearch: vi.fn(),
        openFilters: vi.fn(),
        onOffProductClick: vi.fn(),
        onAddToMeal: vi.fn(),
        loadFavorites: vi.fn(),
        onProductFavoriteToggle: vi.fn(),
        reloadCurrentPage: vi.fn(),
        deleteProductAndReload: vi.fn().mockReturnValue(of(void 0)),
        handleProductDetailsAsync: vi.fn().mockResolvedValue(false),
    } as unknown as ProductListFacadeMock;
}

function createProduct(overrides: Partial<Product> = {}): Product {
    return {
        id: entityId<'product'>('product-1'),
        name: 'Apple',
        barcode: null,
        brand: 'Garden',
        productType: ProductType.Fruit,
        category: null,
        description: null,
        comment: null,
        imageUrl: null,
        imageAssetId: null,
        baseUnit: MeasurementUnit.G,
        baseAmount: 100,
        defaultPortionAmount: 100,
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
