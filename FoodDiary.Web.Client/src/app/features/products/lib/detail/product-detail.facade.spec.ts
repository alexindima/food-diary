import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
    type FavoriteProduct,
    MeasurementUnit,
    type Product,
    ProductType,
    ProductVisibility,
} from '../../../../shared/models/product.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { FavoriteProductService } from '../../api/favorite-product.service';
import { ProductService } from '../../api/product.service';
import { ProductDetailActionResult } from '../../components/detail/product-detail-lib/product-detail.types';
import { ProductDetailFacade } from './product-detail.facade';

const PRODUCT_CALORIES = 120;
const PRODUCT_PROTEINS = 12;
const PRODUCT_FATS = 4;
const PRODUCT_CARBS = 8;
const QUALITY_SCORE_GREEN = 80;
const DEFAULT_PORTION_AMOUNT = 100;

let facade: ProductDetailFacade;
let productService: { getById: ReturnType<typeof vi.fn> };
let favoriteProductService: {
    isFavorite: ReturnType<typeof vi.fn>;
    add: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
    getLookupPage: ReturnType<typeof vi.fn>;
};
let dialogRef: { close: ReturnType<typeof vi.fn> };
let dialogService: { open: ReturnType<typeof vi.fn> };

beforeEach(() => {
    productService = {
        getById: vi.fn(),
    };
    favoriteProductService = {
        isFavorite: vi.fn(),
        add: vi.fn(),
        remove: vi.fn(),
        getLookupPage: vi.fn(),
    };
    dialogRef = {
        close: vi.fn(),
    };
    dialogService = {
        open: vi.fn(),
    };

    productService.getById.mockReturnValue(of(createProduct({ id: entityId<'product'>('duplicated-product') })));
    favoriteProductService.isFavorite.mockReturnValue(of(false));
    favoriteProductService.add.mockReturnValue(of(createFavoriteProduct()));
    favoriteProductService.remove.mockReturnValue(of(null));
    favoriteProductService.getLookupPage.mockReturnValue(of([createFavoriteProduct()]));
    dialogService.open.mockReturnValue({ afterClosed: () => of(false) });

    TestBed.configureTestingModule({
        providers: [
            ProductDetailFacade,
            { provide: ProductService, useValue: productService },
            { provide: FavoriteProductService, useValue: favoriteProductService },
            { provide: FdUiDialogRef, useValue: dialogRef },
            { provide: FdUiDialogService, useValue: dialogService },
            {
                provide: TranslateService,
                useValue: {
                    instant: vi.fn((key: string) => key),
                },
            },
        ],
    });

    facade = TestBed.inject(ProductDetailFacade);
});

describe('ProductDetailFacade favorites', () => {
    it('initializes favorite state from API result', () => {
        favoriteProductService.isFavorite.mockReturnValueOnce(of(true));

        facade.initialize(createProduct({ isFavorite: false }));
        TestBed.tick();

        expect(favoriteProductService.isFavorite).toHaveBeenCalledWith('product-1');
        expect(facade.isFavorite()).toBe(true);
        expect(facade.hasFavoriteChanged()).toBe(false);
    });

    it('adds favorite and tracks changed state', () => {
        const product = createProduct({ isFavorite: false, favoriteProductId: null });
        facade.initialize(product);
        TestBed.tick();

        facade.toggleFavorite(product);

        expect(favoriteProductService.add).toHaveBeenCalledWith('product-1', undefined, DEFAULT_PORTION_AMOUNT);
        expect(facade.isFavorite()).toBe(true);
        expect(facade.isFavoriteLoading()).toBe(false);
        expect(facade.hasFavoriteChanged()).toBe(true);
    });

    it('removes favorite by current favorite id', () => {
        const product = createProduct({ isFavorite: true, favoriteProductId: entityId<'favorite-product'>('favorite-1') });
        favoriteProductService.isFavorite.mockReturnValueOnce(of(true));
        facade.initialize(product);
        TestBed.tick();

        facade.toggleFavorite(product);

        expect(favoriteProductService.remove).toHaveBeenCalledWith('favorite-1');
        expect(favoriteProductService.getLookupPage).not.toHaveBeenCalled();
        expect(facade.isFavorite()).toBe(false);
        expect(facade.isFavoriteLoading()).toBe(false);
    });

    it('falls back to favorites lookup when favorite id is missing', () => {
        const product = createProduct({ isFavorite: true, favoriteProductId: null });
        favoriteProductService.isFavorite.mockReturnValueOnce(of(true));
        facade.initialize(product);
        TestBed.tick();

        facade.toggleFavorite(product);

        expect(favoriteProductService.getLookupPage).toHaveBeenCalled();
        expect(favoriteProductService.remove).toHaveBeenCalledWith('favorite-1');
        expect(facade.isFavorite()).toBe(false);
    });

    it('clears a stale favorite after the lookup shows it was already removed', () => {
        const product = createProduct({ isFavorite: true, favoriteProductId: null });
        favoriteProductService.isFavorite.mockReturnValueOnce(of(true));
        favoriteProductService.getLookupPage.mockReturnValueOnce(
            of([{ ...createFavoriteProduct(), productId: entityId<'product'>('different-product') }]),
        );
        facade.initialize(product);
        TestBed.tick();

        facade.toggleFavorite(product);

        expect(favoriteProductService.getLookupPage).toHaveBeenCalledOnce();
        expect(favoriteProductService.remove).not.toHaveBeenCalled();
        expect(facade.isFavorite()).toBe(false);
        expect(facade.isFavoriteLoading()).toBe(false);
        expect(facade.hasFavoriteChanged()).toBe(true);
    });
});

describe('ProductDetailFacade dialog actions', () => {
    it('closes with no result when favorite state did not change', () => {
        const product = createProduct();
        facade.initialize(product);
        TestBed.tick();

        facade.close(product);

        expect(dialogRef.close).toHaveBeenCalledWith();
    });

    it('closes with favorite changed result when favorite state changed', () => {
        const product = createProduct();
        facade.initialize(product);
        TestBed.tick();
        facade.toggleFavorite(product);

        facade.close(product);

        expect(dialogRef.close).toHaveBeenCalledWith(new ProductDetailActionResult('product-1', 'FavoriteChanged', true));
    });

    it('closes with delete action only after confirmation', () => {
        const product = createProduct();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(true) });

        facade.delete(product);

        expect(dialogRef.close).toHaveBeenCalledWith(new ProductDetailActionResult('product-1', 'Delete', false));
    });
});

describe('ProductDetailFacade duplicate', () => {
    it('loads the full product for an unsaved private draft', () => {
        const product = createProduct();

        facade.duplicate(product);

        expect(productService.getById).toHaveBeenCalledWith('product-1');
        expect(dialogRef.close).toHaveBeenCalledWith(
            expect.objectContaining({
                id: 'duplicated-product',
                action: 'Duplicate',
                copyFrom: createProduct({ id: entityId<'product'>('duplicated-product') }),
            }),
        );
        expect(facade.isDuplicateInProgress()).toBe(true);
    });

    it('keeps the details open when the requested copy is no longer available', () => {
        productService.getById.mockReturnValueOnce(of(null));
        facade.duplicate(createProduct());
        expect(dialogRef.close).not.toHaveBeenCalled();
        expect(facade.isDuplicateInProgress()).toBe(false);
    });

    it('releases duplicate loading state when duplicate request fails', () => {
        productService.getById.mockReturnValueOnce(throwError(() => new Error('Duplicate failed')));

        facade.duplicate(createProduct());

        expect(dialogRef.close).not.toHaveBeenCalled();
        expect(facade.isDuplicateInProgress()).toBe(false);
    });
});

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
        isFavorite: false,
        favoriteProductId: null,
        ...overrides,
    };
}

function createFavoriteProduct(): FavoriteProduct {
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
        qualityScore: 80,
        qualityGrade: 'green',
        isOwnedByCurrentUser: true,
        baseUnit: MeasurementUnit.G,
        preferredPortionAmount: DEFAULT_PORTION_AMOUNT,
        defaultPortionAmount: DEFAULT_PORTION_AMOUNT,
    };
}

describe('Product detail pending requests', () => {
    it('does not overwrite a favorite change with a late initial lookup', () => {
        const lookup = new Subject<boolean>();
        favoriteProductService.isFavorite.mockReturnValue(lookup);
        const product = createProduct({ isFavorite: false });
        facade.initialize(product);
        TestBed.tick();
        facade.toggleFavorite(product);
        lookup.next(false);
        expect(facade.isFavorite()).toBe(true);
        expect(facade.hasFavoriteChanged()).toBe(true);
    });
    it('cancels duplication when the dialog scope is destroyed', () => {
        const pending = new Subject<Product>();
        productService.getById.mockReturnValue(pending);
        facade.duplicate(createProduct());
        facade.duplicate(createProduct());
        expect(productService.getById).toHaveBeenCalledTimes(1);
        TestBed.resetTestingModule();
        expect(pending.observed).toBe(false);
        pending.next(createProduct());
        expect(dialogRef.close).not.toHaveBeenCalled();
    });
    it('keeps favorite state and permits retry after removal fails', () => {
        favoriteProductService.isFavorite.mockReturnValue(of(true));
        const product = createProduct({ isFavorite: true, favoriteProductId: entityId<'favorite-product'>('favorite-1') });
        facade.initialize(product);
        TestBed.tick();
        favoriteProductService.remove.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.toggleFavorite(product);
        expect(facade.isFavorite()).toBe(true);
        expect(facade.isFavoriteLoading()).toBe(false);
        facade.toggleFavorite(product);
        expect(facade.isFavorite()).toBe(false);
    });
    it('ignores repeated favorite clicks until the request completes', () => {
        const pending = new Subject<FavoriteProduct>();
        favoriteProductService.add.mockReturnValue(pending);
        const product = createProduct();
        facade.initialize(product);
        TestBed.tick();
        facade.toggleFavorite(product);
        facade.toggleFavorite(product);
        expect(favoriteProductService.add).toHaveBeenCalledTimes(1);
        pending.next(createFavoriteProduct());
        expect(facade.isFavoriteLoading()).toBe(false);
    });
});

describe('ProductDetailFacade failed favorite discovery', () => {
    it('preserves the known favorite state when the status check fails', () => {
        favoriteProductService.isFavorite.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.initialize(createProduct({ isFavorite: true }));
        TestBed.tick();
        expect(facade.isFavorite()).toBe(true);
    });

    it('preserves favorite state after a failed lookup and permits retrying removal', () => {
        const item = createProduct({ isFavorite: true, favoriteProductId: null });
        favoriteProductService.isFavorite.mockReturnValueOnce(of(true));
        facade.initialize(item);
        TestBed.tick();
        favoriteProductService.getLookupPage.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.toggleFavorite(item);
        expect(facade.isFavorite()).toBe(true);
        expect(facade.isFavoriteLoading()).toBe(false);
        expect(favoriteProductService.remove).not.toHaveBeenCalled();
        facade.toggleFavorite(item);
        expect(favoriteProductService.remove).toHaveBeenCalledTimes(1);
        expect(facade.isFavorite()).toBe(false);
    });
});
