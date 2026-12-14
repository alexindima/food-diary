import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, inject, Injectable } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, Subject } from 'rxjs';

import {
    ConfirmDeleteDialogComponent,
    type ConfirmDeleteDialogData,
} from '../../../components/shared/confirm-delete-dialog/confirm-delete-dialog';
import { NavigationService } from '../../../services/navigation.service';
import { getNumberProperty, getRecordProperty } from '../../../shared/lib/unknown-value.utils';
import type { CreateProductRequest, Product, UpdateProductRequest } from '../../../shared/models/product.data';
import { afterOwnedDialogClosed } from '../../../shared/ui/after-owned-dialog-closed';
import { EditorDialogsService } from '../../../shared/ui/editor-dialogs.service';
import { ProductService } from '../api/product.service';
import type { ProductDeleteResult } from './product-manage.types';

@Injectable()
export class ProductManageFacade {
    private readonly destroyRef = inject(DestroyRef);
    private readonly productService = inject(ProductService);
    private readonly navigationService = inject(NavigationService);
    private readonly fdDialogService = inject(FdUiDialogService);
    private readonly editorDialogs = inject(EditorDialogsService);
    private readonly translateService = inject(TranslateService);
    private readonly toastService = inject(FdUiToastService);

    private readonly committed = new Subject<void>();
    public readonly committed$ = this.committed.asObservable();
    private savedProductForRetry: { original: Product | null; saved: Product } | null = null;

    public constructor() {
        this.destroyRef.onDestroy(() => {
            this.savedProductForRetry = null;
        });
    }

    public async confirmDiscardChangesAsync(data: ConfirmDeleteDialogData): Promise<boolean> {
        return this.editorDialogs.confirmDiscardChangesAsync(data);
    }

    public ensurePremiumAccess(): boolean {
        return this.editorDialogs.ensurePremiumAccess();
    }

    public async deleteProductAsync(product: Product, confirmData: ConfirmDeleteDialogData): Promise<ProductDeleteResult> {
        const dialog = this.fdDialogService.open(ConfirmDeleteDialogComponent, { data: confirmData, preset: 'confirm' });
        const confirmed = await firstValueFrom(afterOwnedDialogClosed(dialog, this.destroyRef), { defaultValue: false });

        if (confirmed !== true || this.destroyRef.destroyed) {
            return 'cancelled';
        }
        return this.deleteConfirmedProductAsync(product.id);
    }

    private async deleteConfirmedProductAsync(id: Product['id']): Promise<ProductDeleteResult> {
        try {
            await firstValueFrom(this.productService.deleteById(id));
            if (!this.destroyRef.destroyed) {
                this.committed.next();
                await this.navigationService.navigateToProductListAsync();
            }
            return 'deleted';
        } catch {
            return 'error';
        }
    }

    public async submitProductAsync(
        product: Product | null,
        productData: CreateProductRequest,
        skipPostSaveRedirect: boolean,
        afterSave?: (product: Product) => Promise<void>,
    ): Promise<{ product: Product | null; error: HttpErrorResponse | null }> {
        try {
            const targetProduct = this.resolveProductForSave(product);
            const isEdit = targetProduct !== null;
            const savedProduct = isEdit
                ? await firstValueFrom(
                      this.productService.update(targetProduct.id, this.buildUpdateProductRequest(targetProduct, productData)),
                  )
                : await firstValueFrom(this.productService.create(productData));

            this.savedProductForRetry = this.destroyRef.destroyed ? null : { original: product, saved: savedProduct };
            const afterSaveError = await this.runAfterSaveAsync(savedProduct, afterSave);
            if (afterSaveError === null) {
                this.committed.next();
            }

            if (!skipPostSaveRedirect && afterSaveError === null) {
                this.toastService.success(
                    this.translateService.instant(isEdit ? 'PRODUCT_DETAIL.EDIT_SUCCESS' : 'PRODUCT_DETAIL.CREATE_SUCCESS'),
                );
                await this.navigationService.navigateToProductListAsync();
            }
            if (afterSaveError === null) {
                this.savedProductForRetry = null;
            }

            return { product: savedProduct, error: afterSaveError };
        } catch (error) {
            return { product: null, error: this.toHttpErrorResponse(error) };
        }
    }

    private resolveProductForSave(product: Product | null): Product | null {
        const retry = this.savedProductForRetry;
        if (retry !== null && retry.original === product) {
            return retry.saved;
        }
        this.savedProductForRetry = null;
        return product;
    }

    private async runAfterSaveAsync(product: Product, afterSave?: (product: Product) => Promise<void>): Promise<HttpErrorResponse | null> {
        try {
            await afterSave?.(product);
            return null;
        } catch (error) {
            return this.toHttpErrorResponse(error);
        }
    }

    private toHttpErrorResponse(error: unknown): HttpErrorResponse {
        if (error instanceof HttpErrorResponse) {
            return error;
        }

        return new HttpErrorResponse({
            error: getRecordProperty(error, 'error') ?? error,
            status: getNumberProperty(error, 'status') ?? 0,
        });
    }

    private buildUpdateProductRequest(product: Product, productData: CreateProductRequest): UpdateProductRequest {
        return {
            ...productData,
            expectedRevision: product.revision ?? undefined,
            clearBarcode: productData.barcode === null,
            clearBrand: productData.brand === null,
            clearCategory: productData.category === null,
            clearDescription: productData.description === null,
            clearComment: productData.comment === null,
            clearImageUrl: productData.imageUrl === null,
            // A URL-only cover has no asset to clear. The clear flag would also remove its URL.
            clearImageAssetId:
                productData.imageAssetId === null && ((productData.imageUrl ?? null) === null || (product.imageAssetId ?? null) !== null),
        };
    }
}
