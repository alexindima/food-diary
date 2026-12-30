import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../../services/auth.service';
import { NavigationService } from '../../../services/navigation.service';
import {
    type CreateProductRequest,
    MeasurementUnit,
    type Product,
    ProductType,
    ProductVisibility,
} from '../../../shared/models/product.data';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { ProductService } from '../api/product.service';
import {
    buildProductData,
    buildProductFormPatch,
    createProductForm,
} from '../components/manage/product-manage-lib/product-manage-form.mapper';
import { productUpdate } from './manage/product-update';
import { ProductManageFacade } from './product-manage.facade';

const product: Product = {
    id: entityId<'product'>('p1'),
    name: 'Test product',
    barcode: null,
    brand: null,
    productType: ProductType.Unknown,
    category: null,
    description: null,
    comment: null,
    imageUrl: null,
    imageAssetId: null,
    baseUnit: MeasurementUnit.G,
    baseAmount: 100,
    defaultPortionAmount: 100,
    caloriesPerBase: 100,
    proteinsPerBase: 10,
    fatsPerBase: 5,
    carbsPerBase: 12,
    fiberPerBase: 1,
    alcoholPerBase: 0,
    usageCount: 0,
    visibility: ProductVisibility.Private,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    isOwnedByCurrentUser: true,
    qualityScore: 80,
    qualityGrade: 'green',
};

const request: CreateProductRequest = {
    name: 'Test product',
    barcode: null,
    brand: null,
    productType: ProductType.Unknown,
    category: null,
    description: null,
    comment: null,
    imageUrl: null,
    imageAssetId: null,
    baseAmount: 100,
    defaultPortionAmount: 100,
    baseUnit: MeasurementUnit.G,
    caloriesPerBase: 100,
    proteinsPerBase: 10,
    fatsPerBase: 5,
    carbsPerBase: 12,
    fiberPerBase: 1,
    alcoholPerBase: 0,
    visibility: ProductVisibility.Private,
};

describe('product changes with legacy measurements and covers', () => {
    const original = { ...product, revision: 'r1' };
    it('retains the revision when assigning a type and changing visibility on an unclassified product', () => {
        expect(
            productUpdate(
                { ...original, productType: null },
                { ...request, category: 'Fruit', productType: ProductType.Fruit, visibility: ProductVisibility.Public },
            ),
        ).toEqual({
            expectedRevision: 'r1',
            category: 'Fruit',
            productType: ProductType.Fruit,
            visibility: ProductVisibility.Public,
        });
    });

    it('sends every nutrient with its new measurement basis when switching to pieces', () => {
        const patch = productUpdate(original, {
            ...request,
            baseUnit: MeasurementUnit.PCS,
            baseAmount: 1,
            defaultPortionAmount: 2,
            unknownNutrients: ['fiberPerBase'],
        });
        expect(patch).toEqual({
            expectedRevision: 'r1',
            baseUnit: MeasurementUnit.PCS,
            baseAmount: 1,
            defaultPortionAmount: 2,
            unknownNutrients: ['fiberPerBase'],
            caloriesPerBase: 100,
            proteinsPerBase: 10,
            fatsPerBase: 5,
            carbsPerBase: 12,
            fiberPerBase: 1,
            alcoholPerBase: 0,
        });
    });
    it('updates only the portion without touching an omitted cover or an unchanged legacy gallery', () => {
        const cover = entityId<'image-asset'>('cover');
        const draft = { ...request, defaultPortionAmount: 25, imageAssetIds: [cover] };
        delete draft.imageAssetId;
        delete draft.imageUrl;
        expect(productUpdate({ ...original, imageAssetId: cover }, draft)).toEqual({ expectedRevision: 'r1', defaultPortionAmount: 25 });
    });
    it('adds a managed gallery independently from an external cover', () => {
        const imageUrl = 'https://example.test/other';
        expect(productUpdate(original, { ...request, imageUrl, imageAssetIds: ['photo'] })).toEqual({
            expectedRevision: 'r1',
            imageAssetIds: ['photo'],
            imageUrl,
        });
    });
});

describe('productUpdate', () => {
    it('keeps the stored nutrients and legacy measurement basis on an unrelated edit', () => {
        const source: Product = {
            ...product,
            revision: 'v1',
            baseAmount: 30,
            caloriesPerBase: 128.12345,
            proteinsPerBase: 2.67891,
            unknownNutrients: ['alcoholPerBase'],
        };
        const model = { ...createProductForm(), ...buildProductFormPatch(source), description: 'New notes' };
        expect(productUpdate(source, buildProductData(model, 'base', source))).toEqual({
            expectedRevision: 'v1',
            description: 'New notes',
        });
    });

    it('preserves zero when a previously unknown nutrient is filled in', () => {
        expect(
            productUpdate({ ...product, revision: 'v1', unknownNutrients: ['alcoholPerBase'] }, { ...request, unknownNutrients: [] }),
        ).toEqual({
            expectedRevision: 'v1',
            unknownNutrients: [],
            alcoholPerBase: 0,
        });
    });

    it('treats a cleared zero as missing without writing a placeholder amount', () => {
        expect(productUpdate({ ...product, revision: 'v1' }, { ...request, unknownNutrients: ['alcoholPerBase'] })).toEqual({
            expectedRevision: 'v1',
            unknownNutrients: ['alcoholPerBase'],
        });
    });

    it('sends the new order and cover together', () => {
        const images = ['front', 'back'].map(imageAssetId => ({ imageAssetId, imageUrl: `https://example.test/${imageAssetId}` }));
        const original = { ...product, revision: 'v2', images, imageAssetId: entityId<'image-asset'>('front') };
        expect(productUpdate(original, { ...request, imageAssetIds: ['back', 'front'], imageAssetId: 'back' })).toEqual({
            expectedRevision: 'v2',
            imageAssetIds: ['back', 'front'],
            imageAssetId: 'back',
        });
    });

    it('only sends visibility and the original revision when the product is in use', () => {
        expect(
            productUpdate(
                { ...product, revision: 'v3', usageCount: 1 },
                { ...request, visibility: ProductVisibility.Public, name: 'Ignore this' },
            ),
        ).toEqual({
            expectedRevision: 'v3',
            visibility: ProductVisibility.Public,
        });
    });
});

@Component({
    template: '',
    providers: [ProductManageFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class ProductManageScopeHost {}

let facade: ProductManageFacade;
let productService: { create: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn>; deleteById: ReturnType<typeof vi.fn> };
let dialogService: { open: ReturnType<typeof vi.fn> };
let toastService: { success: ReturnType<typeof vi.fn> };
let navigationService: {
    navigateToHomeAsync: ReturnType<typeof vi.fn>;
    navigateToProductListAsync: ReturnType<typeof vi.fn>;
    navigateToPremiumAccessAsync: ReturnType<typeof vi.fn>;
};
let authService: { isPremium: ReturnType<typeof vi.fn> };
let translateService: { instant: ReturnType<typeof vi.fn> };

beforeEach(() => {
    productService = {
        create: vi.fn(),
        update: vi.fn(),
        deleteById: vi.fn(),
    };
    dialogService = {
        open: vi.fn(),
    };
    toastService = {
        success: vi.fn(),
    };
    navigationService = {
        navigateToHomeAsync: vi.fn(),
        navigateToProductListAsync: vi.fn(),
        navigateToPremiumAccessAsync: vi.fn(),
    };
    authService = {
        isPremium: vi.fn(),
    };
    translateService = {
        instant: vi.fn((key: string) => key),
    };

    navigationService.navigateToHomeAsync.mockResolvedValue(true);
    navigationService.navigateToProductListAsync.mockResolvedValue(true);
    navigationService.navigateToPremiumAccessAsync.mockResolvedValue(true);
    dialogService.open.mockReturnValue({ afterClosed: () => of(false) });
    productService.create.mockReturnValue(of(product));
    productService.update.mockReturnValue(of(product));
    productService.deleteById.mockReturnValue(of(void 0));
    authService.isPremium.mockReturnValue(true);

    TestBed.configureTestingModule({
        providers: [
            ProductManageFacade,
            { provide: ProductService, useValue: productService },
            { provide: FdUiDialogService, useValue: dialogService },
            { provide: FdUiToastService, useValue: toastService },
            { provide: NavigationService, useValue: navigationService },
            { provide: AuthService, useValue: authService },
            { provide: TranslateService, useValue: translateService },
        ],
    });

    facade = TestBed.inject(ProductManageFacade);
});

describe('ProductManageFacade partial-save retry', () => {
    it('sends the revision from the product loaded by the editor', async () => {
        const revision = 'opened-product-revision';

        await facade.submitProductAsync({ ...product, revision }, request, true);

        expect(productService.update).toHaveBeenCalledExactlyOnceWith(product.id, expect.objectContaining({ expectedRevision: revision }));
    });

    it('updates the created product with current values when post-save synchronization is retried', async () => {
        const syncError = new HttpErrorResponse({ status: HttpStatusCode.ServiceUnavailable });
        const afterSave = vi
            .fn()
            .mockRejectedValueOnce(syncError)
            .mockResolvedValue(void 0);
        const editedRequest = { ...request, name: 'Corrected product' };

        const initial = await facade.submitProductAsync(null, request, false, afterSave);
        const retry = await facade.submitProductAsync(null, editedRequest, false, afterSave);

        expect(initial).toEqual({ product, error: syncError });
        expect(retry).toEqual({ product, error: null });
        expect(productService.create).toHaveBeenCalledOnce();
        expect(productService.update).toHaveBeenCalledWith(product.id, { expectedRevision: undefined, name: editedRequest.name });
        expect(afterSave).toHaveBeenCalledTimes(2);

        await facade.submitProductAsync(null, request, true);
        expect(productService.create).toHaveBeenCalledTimes(2);
    });

    it('retries creation when no product was saved', async () => {
        productService.create.mockReturnValueOnce(throwError(() => new Error('Unavailable'))).mockReturnValueOnce(of(product));

        const initial = await facade.submitProductAsync(null, request, true);
        const retry = await facade.submitProductAsync(null, request, true);

        expect(initial.product).toBeNull();
        expect(retry.product).toBe(product);
        expect(productService.create).toHaveBeenCalledTimes(2);
        expect(productService.update).not.toHaveBeenCalled();
    });

    it('updates the saved product when a post-save redirect failed', async () => {
        navigationService.navigateToProductListAsync.mockRejectedValueOnce(new Error('Navigation unavailable'));

        await facade.submitProductAsync(null, request, false);
        await facade.submitProductAsync(null, request, false);

        expect(productService.create).toHaveBeenCalledOnce();
        expect(productService.update).toHaveBeenCalledWith(product.id, expect.any(Object));
    });

    it('keeps the existing edited product id when synchronization fails and is retried', async () => {
        const afterSave = vi
            .fn()
            .mockRejectedValueOnce(new Error('Sync unavailable'))
            .mockResolvedValue(void 0);

        const opened = { ...product, revision: 'opened-revision' };
        const saved = { ...product, revision: 'saved-revision' };
        productService.update.mockReturnValueOnce(of(saved));

        await facade.submitProductAsync(opened, request, false, afterSave);
        await facade.submitProductAsync(opened, request, false, afterSave);

        expect(productService.create).not.toHaveBeenCalled();
        expect(productService.update).toHaveBeenCalledTimes(2);
        expect(productService.update).toHaveBeenNthCalledWith(
            1,
            product.id,
            expect.objectContaining({ expectedRevision: opened.revision }),
        );
        expect(productService.update).toHaveBeenNthCalledWith(2, product.id, expect.objectContaining({ expectedRevision: saved.revision }));
    });
});

describe('ProductManageFacade scope lifecycle', () => {
    it('keeps a late save response scoped to the editor that started it', async () => {
        const closedEditor = TestBed.createComponent(ProductManageScopeHost);
        const closedFacade = closedEditor.debugElement.injector.get(ProductManageFacade);
        const pendingSave = new Subject<Product>();
        productService.create.mockReturnValueOnce(pendingSave);

        const saveFromClosedEditor = closedFacade.submitProductAsync(null, request, true);
        closedEditor.destroy();
        const openEditor = TestBed.createComponent(ProductManageScopeHost);
        const openFacade = openEditor.debugElement.injector.get(ProductManageFacade);
        const nextProduct = { ...product, name: 'Another product' };
        productService.create.mockReturnValueOnce(of(nextProduct));

        const saveFromOpenEditor = await openFacade.submitProductAsync(null, request, true);
        pendingSave.next(product);
        pendingSave.complete();

        expect(saveFromOpenEditor).toEqual({ product: nextProduct, error: null });
        expect(await saveFromClosedEditor).toEqual({ product, error: null });
        expect(productService.create).toHaveBeenCalledTimes(2);
        expect(productService.update).not.toHaveBeenCalled();
    });

    it('isolates partial saves in component scopes and releases a destroyed scope during synchronization', async () => {
        const firstScope = TestBed.createComponent(ProductManageScopeHost);
        const firstFacade = firstScope.debugElement.injector.get(ProductManageFacade);
        let rejectSync!: (reason: Error) => void;
        const synchronization = new Promise<void>((_resolve, reject) => {
            rejectSync = reject;
        });
        let onSynchronizationStarted!: () => void;
        const started = new Promise<void>(resolve => {
            onSynchronizationStarted = resolve;
        });
        const firstSave = firstFacade.submitProductAsync(null, request, true, async () => {
            onSynchronizationStarted();
            await synchronization;
        });
        await started;
        firstScope.destroy();
        rejectSync(new Error('Sync unavailable'));
        await firstSave;

        const nextScope = TestBed.createComponent(ProductManageScopeHost);
        const nextFacade = nextScope.debugElement.injector.get(ProductManageFacade);
        await nextFacade.submitProductAsync(null, request, true);

        expect(nextFacade).not.toBe(firstFacade);
        expect(productService.create).toHaveBeenCalledTimes(2);
        expect(productService.update).not.toHaveBeenCalled();
        nextScope.destroy();
    });
});

describe('ProductManageFacade submit', () => {
    it('should create product on submit when product is null', async () => {
        const result = await facade.submitProductAsync(null, request, true);

        expect(productService.create).toHaveBeenCalledWith(request);
        expect(result.product).toEqual(product);
        expect(result.error).toBeNull();
    });

    it('should update product on submit when editing existing product', async () => {
        const result = await facade.submitProductAsync(product, { ...request, name: 'New' }, true);
        expect(productService.update).toHaveBeenCalledWith('p1', { expectedRevision: undefined, name: 'New' });
        expect(result.product).toEqual(product);
        expect(result.error).toBeNull();
    });

    it('should return error when save fails', async () => {
        productService.create.mockReturnValueOnce(throwError(() => ({ status: HttpStatusCode.BadRequest })));

        const result = await facade.submitProductAsync(null, request, true);

        expect(result.product).toBeNull();
        expect(result.error?.status).toBe(HttpStatusCode.BadRequest);
    });

    it('should keep saved product when after save hook fails', async () => {
        const afterSave = vi.fn().mockRejectedValue(new HttpErrorResponse({ status: HttpStatusCode.ServiceUnavailable }));

        const result = await facade.submitProductAsync(null, request, true, afterSave);

        expect(afterSave).toHaveBeenCalledWith(product);
        expect(result.product).toEqual(product);
        expect(result.error?.status).toBe(HttpStatusCode.ServiceUnavailable);
    });

    it('should toast and navigate to product list after create in page mode', async () => {
        const result = await facade.submitProductAsync(null, request, false);

        expect(result.product).toEqual(product);
        expect(toastService.success).toHaveBeenCalledWith('PRODUCT_DETAIL.CREATE_SUCCESS');
        expect(navigationService.navigateToProductListAsync).toHaveBeenCalledOnce();
        expect(dialogService.open).not.toHaveBeenCalled();
    });

    it('should toast and navigate to product list after update in page mode', async () => {
        const result = await facade.submitProductAsync(product, request, false);

        expect(result.product).toEqual(product);
        expect(toastService.success).toHaveBeenCalledWith('PRODUCT_DETAIL.EDIT_SUCCESS');
        expect(navigationService.navigateToProductListAsync).toHaveBeenCalledOnce();
        expect(dialogService.open).not.toHaveBeenCalled();
    });

    it('should not toast or navigate after create in dialog mode', async () => {
        const result = await facade.submitProductAsync(null, request, true);

        expect(result.product).toEqual(product);
        expect(toastService.success).not.toHaveBeenCalled();
        expect(navigationService.navigateToProductListAsync).not.toHaveBeenCalled();
    });

    it('should not toast or navigate when after save hook fails in page mode', async () => {
        const afterSave = vi.fn().mockRejectedValue(new HttpErrorResponse({ status: HttpStatusCode.ServiceUnavailable }));

        const result = await facade.submitProductAsync(null, request, false, afterSave);

        expect(result.product).toEqual(product);
        expect(result.error?.status).toBe(HttpStatusCode.ServiceUnavailable);
        expect(toastService.success).not.toHaveBeenCalled();
        expect(navigationService.navigateToProductListAsync).not.toHaveBeenCalled();
    });
});

describe('ProductManageFacade delete', () => {
    it.each([true, false])('ignores confirmation when the editor leaves (confirmed before teardown: %s)', async confirmedBefore => {
        const editor = TestBed.createComponent(ProductManageScopeHost);
        const scoped = editor.debugElement.injector.get(ProductManageFacade);
        const closed = new Subject<boolean>();
        const close = vi.fn();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => closed, close });
        const pending = scoped.deleteProductAsync(product, { title: 'Delete', message: 'Confirm' });
        expect(closed.observed).toBe(true);
        if (confirmedBefore) {
            closed.next(true);
        }
        editor.destroy();
        expect(closed.observed).toBe(false);
        closed.next(true);
        await expect(pending).resolves.toBe('cancelled');
        expect(close).toHaveBeenCalledTimes(confirmedBefore ? 0 : 1);
        expect(productService.deleteById).not.toHaveBeenCalled();
        expect(navigationService.navigateToProductListAsync).not.toHaveBeenCalled();
    });

    it('should delete product and navigate after confirmation', async () => {
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(true) });

        const result = await facade.deleteProductAsync(product, {
            title: 'Delete',
            message: 'Confirm',
        });

        expect(productService.deleteById).toHaveBeenCalledWith('p1');
        expect(navigationService.navigateToProductListAsync).toHaveBeenCalled();
        expect(result).toBe('deleted');
    });
});

describe('Product management decision boundaries', () => {
    it.each([false, undefined])('does not delete or navigate for confirmation %s', async confirmed => {
        dialogService.open.mockReturnValue({ afterClosed: () => of(confirmed) });
        expect(await facade.deleteProductAsync(product, { title: 'Delete', message: 'Confirm' })).toBe('cancelled');
        expect(productService.deleteById).not.toHaveBeenCalled();
        expect(navigationService.navigateToProductListAsync).not.toHaveBeenCalled();
    });
    it('keeps the editor open when deleting fails', async () => {
        dialogService.open.mockReturnValue({ afterClosed: () => of(true) });
        productService.deleteById.mockReturnValue(throwError(() => new Error('offline')));
        expect(await facade.deleteProductAsync(product, { title: 'Delete', message: 'Confirm' })).toBe('error');
        expect(navigationService.navigateToProductListAsync).not.toHaveBeenCalled();
    });
    it.each([true, false, undefined])('requires explicit discard confirmation: %s', async confirmed => {
        dialogService.open.mockReturnValue({ afterClosed: () => of(confirmed) });
        expect(await facade.confirmDiscardChangesAsync({ title: 'Discard', message: 'Confirm' })).toBe(confirmed === true);
    });
    it('allows premium users without opening an upsell', () => {
        expect(facade.ensurePremiumAccess()).toBe(true);
        expect(dialogService.open).not.toHaveBeenCalled();
    });
    it.each([true, false, undefined])('opens premium navigation only when accepted: %s', confirmed => {
        authService.isPremium.mockReturnValue(false);
        dialogService.open.mockReturnValue({ afterClosed: () => of(confirmed) });
        expect(facade.ensurePremiumAccess()).toBe(false);
        expect(navigationService.navigateToPremiumAccessAsync).toHaveBeenCalledTimes(confirmed === true ? 1 : 0);
    });
    it('explicitly clears nullable fields when editing', async () => {
        await facade.submitProductAsync(
            {
                ...product,
                brand: 'A',
                barcode: '1234',
                description: 'old',
                comment: 'old',
                category: 'Fruit',
                productType: ProductType.Other,
                imageUrl: 'old',
                imageAssetId: entityId<'image-asset'>('asset'),
            },
            request,
            true,
        );
        expect(productService.update).toHaveBeenCalledWith(
            product.id,
            expect.objectContaining({
                clearBarcode: true,
                clearBrand: true,
                clearCategory: true,
                clearDescription: true,
                clearComment: true,
                clearImageUrl: true,
                clearImageAssetId: true,
            }),
        );
    });
});
