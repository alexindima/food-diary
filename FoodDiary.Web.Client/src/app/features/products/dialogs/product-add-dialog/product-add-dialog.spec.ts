import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { EMPTY } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MeasurementUnit, type Product, ProductType, ProductVisibility } from '../../../../shared/models/product.data';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { ProductManageFormComponent } from '../../components/manage/product-manage-form/product-manage-form';
import { ProductExternalFoodFacade } from '../../lib/manage/product-external-food.facade';
import { ProductManageFacade } from '../../lib/product-manage.facade';
import { productAddDialogClosePredicate, ProductAddDialogComponent, type ProductAddDialogData } from './product-add-dialog';

const PRODUCT_CALORIES = 120;
const PRODUCT_PROTEINS = 12;
const PRODUCT_FATS = 4;
const PRODUCT_CARBS = 8;
const QUALITY_SCORE_GREEN = 80;

let fixture: ComponentFixture<ProductAddDialogComponent>;
let editor: ProductManageFormComponent;
let dialogRef: { close: ReturnType<typeof vi.fn> };

describe('ProductAddDialogComponent without initial product', () => {
    beforeEach(() => {
        setupComponent();
    });

    it('closes with saved product', () => {
        const product = createProduct();

        editor.saved.emit(product);

        expect(dialogRef.close).toHaveBeenCalledWith(product);
    });

    it('closes with null when cancelled without initial product', () => {
        editor.cancelled.emit();

        expect(dialogRef.close).toHaveBeenCalledWith(null);
    });
});

describe('ProductAddDialogComponent with initial product', () => {
    beforeEach(() => {
        setupComponent(createProduct({ id: entityId<'product'>('initial-product') }));
    });

    it('returns initial product when cancelled', () => {
        editor.cancelled.emit();

        expect(dialogRef.close).toHaveBeenCalledWith(createProduct({ id: entityId<'product'>('initial-product') }));
    });
});

describe('ProductAddDialogComponent dismissal and prefill', () => {
    it('reuses a scanned external result without a second lookup', () => {
        const barcode = '0012345678905';
        const offProduct = { barcode, name: 'Coffee', caloriesPer100G: PRODUCT_CALORIES };
        setupComponent({ initialBarcode: barcode, offProduct, skipBarcodeLookup: true });
        expect(editor['productFormModel']()).toMatchObject({ name: offProduct.name, barcode });
    });

    it('keeps an unknown barcode ready for manual entry without looking it up again', () => {
        const barcode = '0012345678905';
        setupComponent({ initialBarcode: barcode, skipBarcodeLookup: true });
        expect(editor['productFormModel']().barcode).toBe(barcode);
    });

    it('reuses the initial search name and guards repeated system dismissal', async () => {
        setupComponent({ initialName: 'Coffee' });
        expect(editor['productFormModel']().name).toBe('Coffee');
        const leave = vi.spyOn(editor, 'canLeaveAsync').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        expect(productAddDialogClosePredicate(undefined, {}, fixture.componentInstance)).toBe(false);
        expect(productAddDialogClosePredicate(undefined, {}, fixture.componentInstance)).toBe(false);
        await fixture.whenStable();
        expect(leave).toHaveBeenCalledOnce();
        expect(dialogRef.close).not.toHaveBeenCalled();
        expect(productAddDialogClosePredicate(undefined, {}, fixture.componentInstance)).toBe(false);
        await fixture.whenStable();
        expect(dialogRef.close).toHaveBeenCalledExactlyOnceWith(null);
        expect(productAddDialogClosePredicate(null, {}, fixture.componentInstance)).toBe(true);
    });
});

function setupComponent(initialProduct?: Product | ProductAddDialogData): void {
    dialogRef = {
        close: vi.fn(),
    };

    TestBed.configureTestingModule({
        imports: [ProductAddDialogComponent],
        providers: [
            provideRouter([]),
            provideTranslateTesting(),
            { provide: ProductExternalFoodFacade, useValue: {} },
            { provide: ProductManageFacade, useValue: { committed$: EMPTY } },
            { provide: FdUiDialogRef, useValue: dialogRef },
            { provide: FD_UI_DIALOG_DATA, useValue: initialProduct },
        ],
    }).overrideComponent(ProductManageFormComponent, { remove: { providers: [ProductManageFacade] } });
    fixture = TestBed.createComponent(ProductAddDialogComponent);
    fixture.detectChanges();
    editor = fixture.debugElement.query(By.directive(ProductManageFormComponent)).injector.get(ProductManageFormComponent);
    expect(editor.mode()).toBe('dialog');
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
