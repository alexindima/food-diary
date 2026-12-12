import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { EMPTY } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { MeasurementUnit, type Product, ProductType, ProductVisibility } from '../../../../../shared/models/product.data';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { ProductManageFormComponent } from '../../../components/manage/product-manage-form/product-manage-form';
import { ProductExternalFoodFacade } from '../../../lib/manage/product-external-food.facade';
import { ProductManageFacade } from '../../../lib/product-manage.facade';
import { ProductEditComponent } from './product-edit';

const PRODUCT_CALORIES = 120;
const PRODUCT_PROTEINS = 12;
const PRODUCT_FATS = 4;
const PRODUCT_CARBS = 8;
const QUALITY_SCORE_GREEN = 80;

describe('ProductEditComponent', () => {
    it('allows departure when the real edit view has no product to render', async () => {
        TestBed.configureTestingModule({ imports: [ProductEditComponent] });
        const fixture = TestBed.createComponent(ProductEditComponent);
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        expect(fixture.componentInstance.product()).toBeNull();
        expect(host.querySelector('fd-product-manage-form')).toBeNull();
        await expect(fixture.componentInstance.canLeaveAsync()).resolves.toBe(true);
    });

    it('accepts product input for edit form wrapper', () => {
        const product = createProduct();
        TestBed.configureTestingModule({
            imports: [ProductEditComponent],
            providers: [
                provideRouter([]),
                provideTranslateTesting(),
                { provide: ProductExternalFoodFacade, useValue: {} },
                { provide: ProductManageFacade, useValue: { committed$: EMPTY } },
            ],
        }).overrideComponent(ProductManageFormComponent, { remove: { providers: [ProductManageFacade] } });
        const fixture = TestBed.createComponent(ProductEditComponent);

        fixture.componentRef.setInput('product', product);
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        expect(fixture.componentInstance.product()).toEqual(product);
        expect(host.querySelector<HTMLInputElement>('fd-ui-autocomplete input')?.value).toBe(product.name);
    });
});

function createProduct(): Product {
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
    };
}
