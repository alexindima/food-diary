import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { catchError, defaultIfEmpty, finalize, map, type Observable, of, take } from 'rxjs';

import {
    ConfirmDeleteDialogComponent,
    type ConfirmDeleteDialogData,
} from '../../../../components/shared/confirm-delete-dialog/confirm-delete-dialog';
import type { FavoriteProduct, Product } from '../../../../shared/models/product.data';
import { isConsumedQuantity } from '../../../../shared/models/semantics/meal-quantity';
import { FavoriteProductService } from '../../api/favorite-product.service';
import { ProductService } from '../../api/product.service';
import { ProductDetailActionResult } from '../../components/detail/product-detail-lib/product-detail.types';
import { ProductFavoriteChangesService } from '../favorites/product-favorite-changes.service';

@Injectable()
export class ProductDetailFacade {
    private readonly productService = inject(ProductService);
    private readonly favoriteProductService = inject(FavoriteProductService);
    private readonly changes = inject(ProductFavoriteChangesService);
    private readonly dialogRef = inject(FdUiDialogRef<unknown, ProductDetailActionResult>);
    private readonly fdDialogService = inject(FdUiDialogService);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);

    private readonly requested = signal<Product | undefined>(undefined);
    private readonly details = rxResource({
        params: this.requested,
        stream: ({ params }) =>
            this.productService.getById(params.id).pipe(
                map(product => (product?.id === params.id ? product : null)),
                defaultIfEmpty(null),
                catchError(() => of(null)),
            ),
    });
    public readonly product = computed<Product>(() => {
        const product = this.details.value() ?? this.requested();
        if (product === undefined) {
            throw new Error('Product details must be initialized before use');
        }
        return product;
    });
    public readonly loading = this.details.isLoading;
    public readonly failed = computed(() => !this.loading() && this.details.value() === null);
    public readonly isFavorite = computed(() => this.product().isFavorite === true);
    public readonly isFavoriteLoading = signal(false);
    public readonly isDuplicateInProgress = signal(false);
    private allowActions = false;
    private favoriteChanged = false;

    public initialize(product: Product, allowActions = true): void {
        if (this.isFavoriteLoading()) {
            return;
        }
        this.allowActions = allowActions;
        this.favoriteChanged = false;
        this.requested.set(product);
    }

    public retry(): void {
        if (!this.loading() && !this.isFavoriteLoading()) {
            this.details.reload();
        }
    }

    public close(product: Product): void {
        if (this.isFavoriteLoading()) {
            return;
        }
        if (this.favoriteChanged) {
            this.dialogRef.close(new ProductDetailActionResult(product.id, 'FavoriteChanged', true));
            return;
        }
        this.dialogRef.close();
    }

    public edit(product: Product): void {
        if (this.canManage(product) && this.product().isOwnedByCurrentUser) {
            this.dialogRef.close(new ProductDetailActionResult(product.id, 'Edit', this.favoriteChanged));
        }
    }

    public delete(product: Product): void {
        if (!this.canManage(product) || !this.product().isOwnedByCurrentUser || this.product().usageCount > 0) {
            return;
        }
        const current = this.product();
        const data = this.buildConfirmDeleteData(current);
        this.fdDialogService
            .open(ConfirmDeleteDialogComponent, { data, size: 'sm' })
            .afterClosed()
            .pipe(take(1), takeUntilDestroyed(this.destroyRef))
            .subscribe(confirm => {
                if (confirm === true && this.product() === current && this.canManage(current)) {
                    this.dialogRef.close(new ProductDetailActionResult(current.id, 'Delete', this.favoriteChanged));
                }
            });
    }

    public duplicate(product: Product): void {
        if (!this.canManage(product)) {
            return;
        }
        this.isDuplicateInProgress.set(true);
        this.dialogRef.close(new ProductDetailActionResult(product.id, 'Duplicate', this.favoriteChanged, this.product()));
    }

    public toggleFavorite(product: Product, amount?: number): void {
        if (!this.ready() || product.id !== this.product().id) {
            return;
        }
        const current = this.product();
        if (!this.isFavorite()) {
            this.savePortion(amount ?? current.defaultPortionAmount, false);
            return;
        }
        const id = current.favoriteProductId;
        if (id === undefined || id === null || id.length === 0) {
            this.retry();
            return;
        }
        this.mutate(this.favoriteProductService.remove(id).pipe(map(() => null)), 'PRODUCT_FAVORITES.REMOVE_ERROR', false);
    }

    public rememberPortion(amount: number): void {
        if (this.ready()) {
            this.savePortion(amount, true);
        }
    }

    private ready(): boolean {
        return (
            !this.loading() &&
            this.details.value() !== null &&
            this.details.hasValue() &&
            !this.isFavoriteLoading() &&
            !this.isDuplicateInProgress()
        );
    }

    private canManage(product: Product): boolean {
        return this.allowActions && this.ready() && this.product().id === product.id;
    }

    private savePortion(amount: number, notify: boolean): void {
        if (!isConsumedQuantity(amount)) {
            return;
        }
        const { id, favoriteProductId, measurementRevision = 0, preferredPortionAmount } = this.product();
        const errorKey = notify ? 'PRODUCT_PORTION.REMEMBER_ERROR' : 'PRODUCT_FAVORITES.ADD_ERROR';
        if (!this.isFavorite()) {
            this.mutate(this.favoriteProductService.add(id, undefined, amount, measurementRevision), errorKey, notify);
        } else if (favoriteProductId === undefined || favoriteProductId === null || favoriteProductId.length === 0) {
            this.retry();
        } else if (amount !== preferredPortionAmount) {
            this.mutate(
                this.favoriteProductService.update(favoriteProductId, null, amount, {
                    expectedMeasurementRevision: measurementRevision,
                    preserveName: true,
                }),
                errorKey,
                notify,
            );
        }
    }

    private mutate(request: Observable<FavoriteProduct | null>, errorKey: string, notify: boolean): void {
        const product = this.product();
        const unlock = this.dialogRef.acquireDismissalLock();
        this.isFavoriteLoading.set(true);
        request
            .pipe(
                take(1),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.isFavoriteLoading.set(false);
                    unlock();
                }),
            )
            .subscribe({
                next: favorite => {
                    const updated = {
                        ...product,
                        isFavorite: favorite !== null,
                        favoriteProductId: favorite?.id ?? null,
                        preferredPortionAmount: favorite?.preferredPortionAmount ?? null,
                    };
                    this.details.set(updated);
                    this.favoriteChanged = true;
                    this.changes.report(updated, product.isFavorite === true);
                    if (notify) {
                        this.toast.success(this.translate.instant('PRODUCT_PORTION.REMEMBERED'));
                    }
                },
                error: (error: unknown) => {
                    this.toast.error(this.translate.instant(errorKey));
                    if (
                        error instanceof HttpErrorResponse &&
                        (error.status === HTTP_STATUS.Conflict || error.status === HTTP_STATUS.NotFound)
                    ) {
                        this.details.reload();
                    }
                },
            });
    }

    private buildConfirmDeleteData(product: Product): ConfirmDeleteDialogData {
        return {
            title: this.translate.instant('CONFIRM_DELETE.TITLE', {
                type: this.translate.instant('PRODUCT_DETAIL.ENTITY_NAME'),
            }),
            message: this.translate.instant('CONFIRM_DELETE.MESSAGE', { name: product.name }),
            name: product.name,
            entityType: this.translate.instant('PRODUCT_DETAIL.ENTITY_NAME'),
            confirmLabel: this.translate.instant('CONFIRM_DELETE.CONFIRM'),
            cancelLabel: this.translate.instant('CONFIRM_DELETE.CANCEL'),
        };
    }
}
