import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form } from '@angular/forms/signals';
import { provideTranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PagedData } from '../../../../shared/lib/paged-data.data';
import {
    type FavoriteProduct,
    MeasurementUnit,
    type Product,
    ProductType,
    ProductVisibility,
} from '../../../../shared/models/product.data';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { ProductListFacade } from '../../lib/list/product-list.facade';
import type { OpenFoodFactsProduct } from '../../models/open-food-facts.data';
import { ProductAddDialogComponent } from '../product-add-dialog/product-add-dialog';
import { ProductListDialogComponent } from './product-list-dialog';
import type { ProductSelectItemViewModel } from './product-list-dialog.types';

const PRODUCT_CALORIES = 120;
const PRODUCT_PROTEINS = 12;
const PRODUCT_FATS = 4;
const PRODUCT_CARBS = 8;
const QUALITY_SCORE_GREEN = 80;
const PAGE_SIZE = 10;

describe('ProductListDialogComponent', () => {
    it('maps products to selectable dialog items with resolved images', () => {
        const product = createProduct();
        const { component, facade, fixture } = setupComponent();
        facade.productData.setData({ data: [product], page: 1, limit: PAGE_SIZE, totalPages: 1, totalItems: 1 });
        facade.resolveImage.mockReturnValue('https://example.test/apple.jpg');

        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector('.product-select__thumb img')?.getAttribute('src')).toBe(
            'https://example.test/apple.jpg',
        );
        expect(readProductItems(component)).toEqual([
            {
                product,
                imageUrl: 'https://example.test/apple.jpg',
            },
        ]);
    });

    it('closes dialog with selected product when used as a dialog', () => {
        const product = createProduct();
        const { fixture, facade, dialogRef } = setupComponent();

        facade.productData.setData({ data: [product], page: 1, limit: PAGE_SIZE, totalItems: 1, totalPages: 1 });
        fixture.detectChanges();
        clickButton(fixture, '.product-select__action button');

        expect(dialogRef.close).toHaveBeenCalledWith(product);
    });

    it('emits selected product when embedded', () => {
        const product = createProduct();
        const { component, fixture, facade, dialogRef } = setupComponent();
        const selected: Product[] = [];
        component['productSelected'].subscribe(value => {
            selected.push(value);
        });
        fixture.componentRef.setInput('embedded', true);
        fixture.detectChanges();

        facade.productData.setData({ data: [product], page: 1, limit: PAGE_SIZE, totalItems: 1, totalPages: 1 });
        fixture.detectChanges();
        clickButton(fixture, '.product-select__action button');

        expect(dialogRef.close).not.toHaveBeenCalled();
        expect(selected).toEqual([product]);
    });

    it('opens add product dialog and forwards created product to selection flow', () => {
        const product = createProduct();
        const { fixture, dialogService, dialogRef } = setupComponent();
        dialogService.open.mockReturnValue({ afterClosed: () => of(product) });

        clickButton(fixture, '.product-select__footer button');

        expect(dialogService.open).toHaveBeenCalledWith(ProductAddDialogComponent, expect.objectContaining({ preset: 'fullscreen' }));
        expect(dialogRef.close).toHaveBeenCalledWith(product);
    });

    it('ignores canceled add product dialog', () => {
        const { fixture, dialogService, dialogRef } = setupComponent();
        dialogService.open.mockReturnValue({ afterClosed: () => of(null) });

        clickButton(fixture, '.product-select__footer button');

        expect(dialogRef.close).not.toHaveBeenCalled();
    });

    it('opens structured product filters from picker controls', () => {
        const { fixture, facade } = setupComponent();

        clickButton(fixture, '.product-select__filter-button button');

        expect(facade.openFilters).toHaveBeenCalledTimes(1);
    });
});

function clickButton(fixture: ComponentFixture<ProductListDialogComponent>, selector: string): void {
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(selector);
    if (button === null) {
        throw new Error(`Missing picker action ${selector}`);
    }
    button.click();
}

function setupComponent(): {
    fixture: ComponentFixture<ProductListDialogComponent>;
    component: ProductListDialogComponent;
    facade: ProductListFacadeMock;
    dialogService: { open: ReturnType<typeof vi.fn> };
    dialogRef: { close: ReturnType<typeof vi.fn> };
} {
    const facade = createProductListFacadeMock();
    const dialogService = { open: vi.fn() };
    const dialogRef = { close: vi.fn() };
    facade.fdDialogService = dialogService;

    TestBed.configureTestingModule({
        imports: [ProductListDialogComponent],
        providers: [provideTranslateService({ lang: 'en' }), { provide: FdUiDialogRef, useValue: dialogRef }],
    });
    TestBed.overrideComponent(ProductListDialogComponent, {
        set: {
            providers: [
                {
                    provide: ProductListFacade,
                    useFactory: (): ProductListFacadeMock => ({ ...facade, searchForm: form(facade.searchModel) }),
                },
                { provide: FdUiDialogService, useValue: dialogService },
            ],
        },
    });

    const fixture = TestBed.createComponent(ProductListDialogComponent);
    fixture.detectChanges();

    return { fixture, component: fixture.componentInstance, facade, dialogService, dialogRef };
}

type ProductListFacadeMock = Omit<ProductListFacade, 'fdDialogService' | 'navigationService'> & {
    fdDialogService: { open: ReturnType<typeof vi.fn> };
    navigationService: object;
    resolveImage: ReturnType<typeof vi.fn>;
};

function readProductItems(component: ProductListDialogComponent): ProductSelectItemViewModel[] {
    return (component as unknown as { productItems: () => ProductSelectItemViewModel[] }).productItems();
}

function createProductListFacadeMock(): ProductListFacadeMock {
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
        recentProductItems: signal([]),
        allProductItems: signal([]),
        hasVisibleProducts: signal(false),
        selectedProductTypes: signal([]),
        activeFilterCount: signal(0),
        hasActiveFilters: signal(false),
        isEmptyState: signal(true),
        allProductsSectionLabelKey: signal('PRODUCT_LIST.ALL_PRODUCTS'),
        isMobileSearchVisible: signal(false),
        offProducts: signal<OpenFoodFactsProduct[]>([]),
        offLoading: signal(false),
        pageSize: PAGE_SIZE,
        fdDialogService: { open: vi.fn() },
        navigationService: {},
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
