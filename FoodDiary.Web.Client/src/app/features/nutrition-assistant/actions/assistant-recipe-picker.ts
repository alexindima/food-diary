import { DestroyRef, inject, Injectable } from '@angular/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { firstValueFrom } from 'rxjs';

import { ItemSelectDialogComponent } from '../../../shared/dialogs/item-select-dialog/item-select-dialog';
import type {
    ItemSelectDialogData,
    ItemSelection,
} from '../../../shared/dialogs/item-select-dialog/item-select-dialog-lib/item-select-dialog.types';
import type { Recipe } from '../../../shared/models/recipe.data';
import { afterOwnedDialogClosed } from '../../../shared/ui/after-owned-dialog-closed';

// eslint-disable-next-line @angular-eslint/use-injectable-provided-in -- Closing the action must also close its picker via the component's DestroyRef.
@Injectable()
export class AssistantRecipePicker {
    private readonly dialogs = inject(FdUiDialogService);
    private readonly destroyed = inject(DestroyRef);

    public async pickAsync(): Promise<Recipe | null> {
        const dialog = this.dialogs.open<ItemSelectDialogComponent, ItemSelectDialogData, ItemSelection | null>(ItemSelectDialogComponent, {
            size: 'lg',
            data: { initialTab: 'Recipe', lockInitialTab: true, hideAmount: true },
        });
        const item = await firstValueFrom(afterOwnedDialogClosed(dialog, this.destroyed), { defaultValue: null });
        return item?.type === 'Recipe' ? item.recipe : null;
    }
}
