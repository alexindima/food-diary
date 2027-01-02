import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';

import { ItemSelectDialogComponent } from '../../../shared/dialogs/item-select-dialog/item-select-dialog';
import type {
    ItemSelectDialogData,
    PickedFood,
} from '../../../shared/dialogs/item-select-dialog/item-select-dialog-lib/item-select-dialog.types';
import type { RecipeId } from '../../../shared/models/semantics/entity-id';

@Component({
    selector: 'fd-plan-recipe-picker',
    imports: [ItemSelectDialogComponent],
    templateUrl: './plan-recipe-picker.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanRecipePickerComponent {
    protected readonly ref = inject<FdUiDialogRef<PlanRecipePickerComponent, RecipeId>>(FdUiDialogRef);
    protected readonly options: ItemSelectDialogData = { initialTab: 'Recipe', lockInitialTab: true, hideAmount: true };

    protected select(food: PickedFood): void {
        if (food.type === 'Recipe') {
            this.ref.close(food.recipe.id);
        }
    }
}
