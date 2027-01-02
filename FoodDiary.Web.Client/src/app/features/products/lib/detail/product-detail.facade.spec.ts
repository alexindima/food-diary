import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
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
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../shared/models/semantics/meal-quantity';
import { FavoriteProductService } from '../../api/favorite-product.service';
import { ProductService } from '../../api/product.service';
import { ProductDetailActionResult } from '../../components/detail/product-detail-lib/product-detail.types';
import { ProductFavoriteChangesService } from '../favorites/product-favorite-changes.service';
import { ProductDetailFacade } from './product-detail.facade';

const PRODUCT_CALORIES = 120;
const PRODUCT_PROTEINS = 12;
const PRODUCT_FATS = 4;
const PRODUCT_CARBS = 8;
const QUALITY_SCORE_GREEN = 80;
const DEFAULT_PORTION_AMOUNT = 100;
const PERSONAL_PORTION = 150;

const productService = { getById: vi.fn<ProductService['getById']>() };
const favorites = {
    add: vi.fn<FavoriteProductService['add']>(),
    update: vi.fn<FavoriteProductService['update']>(),
    remove: vi.fn<FavoriteProductService['remove']>(),
};
const unlock = vi.fn();
const dialogRef = { close: vi.fn(), acquireDismissalLock: vi.fn(() => unlock) };
const dialogs = { open: vi.fn() };
const toast = { error: vi.fn(), success: vi.fn() };
const changes = vi.fn();
const current = createProduct({ measurementRevision: 3, lastPortionAmount: 170 });
const saved = createFavoriteProduct();
const starred = { ...current, isFavorite: true, favoriteProductId: saved.id, preferredPortionAmount: saved.preferredPortionAmount };
let facade: ProductDetailFacade;

beforeEach(() => {
    vi.resetAllMocks();
    productService.getById.mockReturnValue(of(current));
    favorites.add.mockReturnValue(of(saved));
    favorites.update.mockReturnValue(of(saved));
    favorites.remove.mockReturnValue(of(undefined));
    TestBed.configureTestingModule({
        providers: [
            ProductDetailFacade,
            { provide: ProductService, useValue: productService },
            { provide: FavoriteProductService, useValue: favorites },
            { provide: FdUiDialogRef, useValue: dialogRef },
            { provide: FdUiDialogService, useValue: dialogs },
            { provide: FdUiToastService, useValue: toast },
            { provide: TranslateService, useValue: { instant: (key: string): string => key } },
        ],
    });
    facade = TestBed.inject(ProductDetailFacade);
    TestBed.inject(ProductFavoriteChangesService).changes$.subscribe(changes);
});

function open(product: Product = current, allowActions = true): void {
    productService.getById.mockReturnValueOnce(of(product));
    facade.initialize(product, allowActions);
    TestBed.tick();
}

describe('Product detail read', () => {
    it('requires a current product before exposing its details', () => {
        expect(() => facade.product()).toThrow('Product details must be initialized before use');
    });
    it('returns the edit action for an owned catalog product', () => {
        open();
        facade.edit(current);
        expect(dialogRef.close).toHaveBeenCalledWith(new ProductDetailActionResult(current.id, 'Edit', false));
    });
    it.each(['remove', 'remember'])('refreshes a favorite without its id instead of guessing how to %s', action => {
        const missing = { ...starred, favoriteProductId: null };
        open(missing);
        productService.getById.mockReturnValueOnce(of(starred));
        if (action === 'remove') {
            facade.toggleFavorite(missing);
        } else {
            facade.rememberPortion(PERSONAL_PORTION);
        }
        TestBed.tick();
        expect(favorites.update).not.toHaveBeenCalled();
        expect(favorites.remove).not.toHaveBeenCalled();
        expect(facade.product()).toEqual(starred);
    });
    it('renders the supplied product immediately but prevents writes until the complete response arrives', async () => {
        const read = new Subject<Product>();
        productService.getById.mockReturnValueOnce(read);
        facade.initialize(current);
        expect(facade.product()).toBe(current);
        TestBed.tick();
        expect(facade.loading()).toBe(true);
        facade.toggleFavorite(current);
        facade.duplicate(current);
        expect(favorites.add).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();
        read.next(starred);
        await TestBed.inject(ApplicationRef).whenStable();
        TestBed.tick();
        expect(facade.product()).toEqual(starred);
        expect(facade.isFavorite()).toBe(true);
        expect(facade.failed()).toBe(false);
        expect(productService.getById).toHaveBeenCalledExactlyOnceWith(current.id);
        facade.close(current);
        expect(dialogRef.close).toHaveBeenCalledWith();
    });
    it('keeps known details on failure, blocks a stale write and retries', () => {
        productService.getById.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.initialize(starred);
        TestBed.tick();
        expect(facade.failed()).toBe(true);
        expect(facade.isFavorite()).toBe(true);
        facade.rememberPortion(PERSONAL_PORTION);
        expect(favorites.update).not.toHaveBeenCalled();
        facade.retry();
        TestBed.tick();
        expect(facade.failed()).toBe(false);
        expect(facade.product()).toEqual(current);
        expect(facade.isFavorite()).toBe(false);
    });
    it.each([null, createProduct({ id: entityId<'product'>('other') })])(
        'does not accept an inaccessible or mismatched record',
        product => {
            productService.getById.mockReturnValueOnce(of(product));
            facade.initialize(current);
            TestBed.tick();
            expect(facade.failed()).toBe(true);
            facade.edit(current);
            expect(dialogRef.close).not.toHaveBeenCalled();
        },
    );
    it('cancels late reads when the dialog is destroyed', () => {
        const read = new Subject<Product>();
        productService.getById.mockReturnValueOnce(read);
        facade.initialize(current);
        TestBed.tick();
        TestBed.resetTestingModule();
        expect(read.observed).toBe(false);
    });
});

describe('Product detail favorite mutations', () => {
    it('stars without saving a portion or alias and removes via the returned id', () => {
        open();
        facade.toggleFavorite(current);
        expect(favorites.add).toHaveBeenCalledExactlyOnceWith(current.id, undefined, undefined, current.measurementRevision);
        const withoutPortion = { ...starred, preferredPortionAmount: null };
        expect(changes).toHaveBeenCalledWith({ product: withoutPortion, wasFavorite: false });
        expect(facade.product()).toEqual(withoutPortion);
        facade.toggleFavorite(current);
        expect(favorites.remove).toHaveBeenCalledExactlyOnceWith(saved.id);
        expect(facade.product().preferredPortionAmount).toBeNull();
        expect(facade.isFavorite()).toBe(false);
        expect(changes).toHaveBeenCalledTimes(2);
    });
    it('remembers a changed portion without overwriting the name or changing the favorite count', () => {
        const amount = 150;
        open(starred);
        favorites.update.mockReturnValueOnce(of({ ...saved, hasPreferredPortion: true, preferredPortionAmount: amount }));
        facade.rememberPortion(amount);
        expect(favorites.update).toHaveBeenCalledExactlyOnceWith(saved.id, null, amount, {
            expectedMeasurementRevision: current.measurementRevision,
            preserveName: true,
        });
        expect(favorites.add).not.toHaveBeenCalled();
        expect(facade.product().preferredPortionAmount).toBe(amount);
        expect(changes).toHaveBeenCalledExactlyOnceWith({ product: facade.product(), wasFavorite: true });
        expect(toast.success).toHaveBeenCalledWith('PRODUCT_PORTION.REMEMBERED');
        facade.close(facade.product());
        expect(dialogRef.close).toHaveBeenCalledWith(new ProductDetailActionResult(current.id, 'FavoriteChanged', true));
    });
    it('locks dismissal and ignores concurrent writes until the mutation completes', () => {
        const pending = new Subject<FavoriteProduct>();
        open();
        favorites.add.mockReturnValueOnce(pending);
        facade.rememberPortion(PERSONAL_PORTION);
        facade.toggleFavorite(current);
        facade.initialize(createProduct({ id: entityId<'product'>('other') }));
        facade.retry();
        TestBed.tick();
        expect(productService.getById).toHaveBeenCalledOnce();
        expect(facade.product()).toEqual(current);
        facade.close(current);
        expect(facade.isFavoriteLoading()).toBe(true);
        expect(dialogRef.close).not.toHaveBeenCalled();
        expect(dialogRef.acquireDismissalLock).toHaveBeenCalledOnce();
        expect(unlock).not.toHaveBeenCalled();
        expect(favorites.add).toHaveBeenCalledOnce();
        pending.next(saved);
        expect(unlock).toHaveBeenCalledOnce();
        expect(facade.isFavoriteLoading()).toBe(false);
    });
});

describe('Product detail favorite recovery', () => {
    it('keeps the previous favorite on failures and unlocks for another try', () => {
        open(starred);
        favorites.remove.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.toggleFavorite(starred);
        expect(facade.isFavorite()).toBe(true);
        expect(facade.isFavoriteLoading()).toBe(false);
        expect(toast.error).toHaveBeenCalledWith('PRODUCT_FAVORITES.REMOVE_ERROR');
        expect(unlock).toHaveBeenCalledOnce();
        expect(changes).not.toHaveBeenCalled();
        facade.toggleFavorite(starred);
        expect(facade.isFavorite()).toBe(false);
    });
    it.each([HttpStatusCode.Conflict, HttpStatusCode.NotFound])(
        'refreshes stale data without replaying the old amount after %s',
        status => {
            open(starred);
            favorites.update.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status })));
            const refreshed = { ...starred, measurementRevision: 4, baseUnit: MeasurementUnit.PCS, preferredPortionAmount: null };
            productService.getById.mockReturnValueOnce(of(refreshed));
            facade.rememberPortion(PERSONAL_PORTION);
            TestBed.tick();
            expect(facade.product()).toEqual(refreshed);
            expect(favorites.update).toHaveBeenCalledOnce();
            expect(changes).not.toHaveBeenCalled();
        },
    );
    it('refuses invalid amounts and skips unchanged preferences', () => {
        open(starred);
        for (const amount of [0, NaN, -1, MAXIMUM_CONSUMED_QUANTITY + 1, DEFAULT_PORTION_AMOUNT]) {
            facade.rememberPortion(amount);
        }
        expect(favorites.update).not.toHaveBeenCalled();
    });
});

describe('Product detail actions', () => {
    it('ignores stale delete confirmation after a different product has been loaded', () => {
        open();
        const confirmation = new Subject<boolean>();
        dialogs.open.mockReturnValueOnce({ afterClosed: () => confirmation });
        facade.delete(current);
        open(createProduct({ id: entityId<'product'>('other') }));
        confirmation.next(true);
        expect(dialogRef.close).not.toHaveBeenCalled();
    });
    it('reuses the reviewed product including its images for an unsaved private copy', () => {
        const source = { ...current, images: [{ imageAssetId: null, imageUrl: '/cover.jpg' }] };
        open(source);
        facade.duplicate(current);
        facade.duplicate(current);
        expect(productService.getById).toHaveBeenCalledOnce();
        expect(dialogRef.close).toHaveBeenCalledExactlyOnceWith(new ProductDetailActionResult(current.id, 'Duplicate', false, source));
    });
    it('only deletes unused owned products after confirmation', () => {
        open();
        dialogs.open.mockReturnValueOnce({ afterClosed: () => of(true) });
        facade.delete(current);
        expect(dialogRef.close).toHaveBeenCalledWith(new ProductDetailActionResult(current.id, 'Delete', false));
    });
    it('keeps catalog editing, copying and deleting out of the draft dialog', () => {
        open(current, false);
        facade.edit(current);
        facade.delete(current);
        facade.duplicate(current);
        expect(dialogs.open).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();
    });
    it('prevents another owner’s product from being edited or deleted', () => {
        open({ ...current, isOwnedByCurrentUser: false });
        facade.edit(current);
        facade.delete(current);
        expect(dialogs.open).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();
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
