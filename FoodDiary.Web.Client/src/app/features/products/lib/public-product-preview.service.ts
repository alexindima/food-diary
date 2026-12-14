import { type DestroyRef, inject, Service } from '@angular/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';

import type { ProductId } from '../../../shared/models/semantics/entity-id';
import { afterOwnedDialogClosed } from '../../../shared/ui/after-owned-dialog-closed';

@Service()
export class PublicProductPreviewService {
    private readonly dialogs = inject(FdUiDialogService);

    public async openAsync(id: ProductId, owner: DestroyRef, isCurrent: () => boolean): Promise<void> {
        const { PublicProductPreviewComponent } = await import('../dialogs/public-product-preview/public-product-preview');
        if (owner.destroyed || !isCurrent()) {
            return;
        }
        const dialog = this.dialogs.open(PublicProductPreviewComponent, { size: 'lg', data: id });
        afterOwnedDialogClosed(dialog, owner).subscribe();
    }
}
