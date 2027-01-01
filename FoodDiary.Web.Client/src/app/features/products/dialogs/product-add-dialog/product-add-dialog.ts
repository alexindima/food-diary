import { ChangeDetectionStrategy, Component, DestroyRef, inject, viewChild } from '@angular/core';
import { FdTourHostComponent, FdTourService } from 'fd-tour';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';

import type { Product } from '../../../../shared/models/product.data';
import { ProductManageFormComponent } from '../../components/manage/product-manage-form/product-manage-form';
import type { ProductManagePrefill } from '../../components/manage/product-manage-lib/product-manage-form.types';

export type ProductAddDialogData = Pick<ProductManagePrefill, 'initialName' | 'offProduct' | 'skipBarcodeLookup'> & {
    initialBarcode?: string;
};

export function productAddDialogClosePredicate(_result: unknown, _config: unknown, instance: unknown): boolean {
    return !(instance instanceof ProductAddDialogComponent) || instance.canDismiss();
}

@Component({
    selector: 'fd-product-add-dialog',
    imports: [ProductManageFormComponent, FdTourHostComponent],
    templateUrl: './product-add-dialog.html',
    styleUrl: './product-add-dialog.scss',
    providers: [FdTourService],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductAddDialogComponent {
    private readonly dialogRef = inject(FdUiDialogRef<ProductAddDialogComponent, Product | null>);
    private readonly data = inject<ProductAddDialogData | Product | null>(FD_UI_DIALOG_DATA, { optional: true }) ?? null;
    private readonly destroyRef = inject(DestroyRef);
    private readonly editor = viewChild(ProductManageFormComponent);
    private closeApproved = false;
    private checkingDismissal = false;
    private readonly initialProduct = this.data !== null && 'id' in this.data ? this.data : null;
    protected readonly prefill: ProductManagePrefill | null =
        this.data !== null && !('id' in this.data)
            ? {
                  initialName: this.data.initialName,
                  barcode: this.data.initialBarcode,
                  offProduct: this.data.offProduct,
                  skipBarcodeLookup: this.data.skipBarcodeLookup,
              }
            : null;

    // eslint-disable-next-line local/prefer-protected-template-members -- Synchronous CDK closePredicate delegates to this editor.
    public canDismiss(): boolean {
        const editor = this.editor();
        if (editor === undefined || this.closeApproved || this.destroyRef.destroyed) {
            return true;
        }
        if (!this.checkingDismissal) {
            this.checkingDismissal = true;
            void this.confirmDismissalAsync(editor);
        }
        return false;
    }

    private async confirmDismissalAsync(editor: ProductManageFormComponent): Promise<void> {
        try {
            if ((await editor.canLeaveAsync()) && !this.destroyRef.destroyed) {
                this.onCancel();
            }
        } finally {
            this.checkingDismissal = false;
        }
    }

    protected onSaved(product: Product): void {
        this.closeApproved = true;
        this.dialogRef.close(product);
    }

    protected onCancel(): void {
        this.closeApproved = true;
        this.dialogRef.close(this.initialProduct ?? null);
    }
}
