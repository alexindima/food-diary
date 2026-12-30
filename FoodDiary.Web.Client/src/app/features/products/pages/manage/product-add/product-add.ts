import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';

import { canLeaveEditor, type UnsavedEditor } from '../../../../../shared/forms/unsaved-editor';
import { getRecordProperty, getStringProperty, isRecord } from '../../../../../shared/lib/unknown-value.utils';
import { MeasurementUnit, type Product, PRODUCT_NUTRIENT_FIELDS } from '../../../../../shared/models/product.data';
import { ProductManageFormComponent } from '../../../components/manage/product-manage-form/product-manage-form';
import type { ProductManagePrefill } from '../../../components/manage/product-manage-lib/product-manage-form.types';
import type { OpenFoodFactsProduct } from '../../../models/open-food-facts.data';

@Component({
    selector: 'fd-product-add',
    imports: [ProductManageFormComponent],
    templateUrl: './product-add.html',
    styleUrls: ['./product-add.scss', '../../../components/manage/product-manage-form/product-manage-form.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductAddComponent implements UnsavedEditor {
    private readonly router = inject(Router);
    private readonly location = inject(Location);

    private readonly editor = viewChild(ProductManageFormComponent);
    protected readonly prefill = signal<ProductManagePrefill | null>(this.getNavigationPrefill());

    // eslint-disable-next-line local/prefer-protected-template-members -- Public editor departure contract used by the router and parent view queries.
    public async canLeaveAsync(): Promise<boolean> {
        return canLeaveEditor(this.editor());
    }
    private getNavigationPrefill(): ProductManagePrefill | null {
        const state: unknown = this.router.currentNavigation()?.extras.state ?? this.location.getState();
        const offProduct = getRecordProperty(state, 'offProduct');
        const barcode = getStringProperty(state, 'barcode') ?? getStringProperty(state, 'initialBarcode');
        const initialName = getStringProperty(state, 'initialName')?.trim();
        const copyFrom = getRecordProperty(state, 'copyFrom');

        return {
            ...(initialName !== undefined && initialName.length > 0 && { initialName }),
            ...(isCopySource(copyFrom) && { copyFrom }),
            barcode: barcode ?? null,
            offProduct: this.isOpenFoodFactsProduct(offProduct) ? offProduct : null,
        };
    }

    private isOpenFoodFactsProduct(value: unknown): value is OpenFoodFactsProduct {
        return (
            typeof value === 'object' &&
            value !== null &&
            typeof Object.getOwnPropertyDescriptor(value, 'barcode')?.value === 'string' &&
            typeof Object.getOwnPropertyDescriptor(value, 'name')?.value === 'string'
        );
    }
}

function isCopySource(value: unknown): value is Product {
    return (
        isRecord(value) &&
        typeof value['id'] === 'string' &&
        typeof value['name'] === 'string' &&
        typeof value['isOwnedByCurrentUser'] === 'boolean' &&
        Object.values(MeasurementUnit).some(unit => unit === value['baseUnit']) &&
        Number.isFinite(value['baseAmount']) &&
        Number.isFinite(value['defaultPortionAmount']) &&
        PRODUCT_NUTRIENT_FIELDS.every(field => Number.isFinite(value[field])) &&
        isValidCopyMetadata(value)
    );
}

function isValidCopyMetadata(value: Record<string, unknown>): boolean {
    const unknownNutrients = value['unknownNutrients'] ?? [];
    const images = value['images'] ?? [];
    const fields = ['category', 'productType', 'barcode', 'brand', 'description', 'comment', 'imageUrl', 'imageAssetId'];
    return (
        fields.every(field => typeof (value[field] ?? '') === 'string') &&
        Array.isArray(unknownNutrients) &&
        Array.isArray(images) &&
        images.every(image => isRecord(image) && typeof image['imageUrl'] === 'string' && typeof (image['imageAssetId'] ?? '') === 'string')
    );
}
