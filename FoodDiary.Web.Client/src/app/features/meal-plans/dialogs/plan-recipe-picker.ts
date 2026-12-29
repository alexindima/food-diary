import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';

import type { RecipeId } from '../../../shared/models/semantics/entity-id';
import { RecipeSelectDialogComponent } from '../../recipes/contracts/recipe-select-dialog';

@Component({
    selector: 'fd-plan-recipe-picker',
    imports: [FdUiDialogComponent, RecipeSelectDialogComponent, TranslatePipe],
    templateUrl: './plan-recipe-picker.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanRecipePickerComponent {
    protected readonly ref = inject<FdUiDialogRef<PlanRecipePickerComponent, RecipeId>>(FdUiDialogRef);
}
