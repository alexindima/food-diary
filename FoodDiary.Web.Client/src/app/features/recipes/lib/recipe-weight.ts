import { DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize } from 'rxjs';

import type { Recipe } from '../../../shared/models/recipe.data';
import type { RecipeId } from '../../../shared/models/semantics/entity-id';
import type { RecipeWeightDialogComponent } from '../dialogs/recipe-weight/recipe-weight';

// Updating a used recipe is limited to its cooked weight, without replacing a pending proposal.
export function canWeighRecipe(recipe: Recipe): boolean {
    return (
        recipe.isOwnedByCurrentUser &&
        (recipe.usageCount === 0 || recipe.publicationStatus === null || recipe.publicationStatus === undefined)
    );
}

export function injectRecipeWeight(onSaved: () => void): (id: RecipeId) => Promise<void> {
    const dialogs = inject(FdUiDialogService);
    const destroy = inject(DestroyRef);
    const toast = inject(FdUiToastService);
    const translate = inject(TranslateService);
    let pending = false;
    return async recipeId => {
        if (pending) {
            return;
        }
        pending = true;
        try {
            const { RecipeWeightDialogComponent: component } = await import('../dialogs/recipe-weight/recipe-weight');
            if (destroy.destroyed) {
                return;
            }
            dialogs
                .open<RecipeWeightDialogComponent, { recipeId: RecipeId }, boolean>(component, { size: 'sm', data: { recipeId } })
                .afterClosed()
                .pipe(
                    takeUntilDestroyed(destroy),
                    finalize(() => {
                        pending = false;
                    }),
                )
                .subscribe(saved => {
                    if (saved === true) {
                        onSaved();
                    }
                });
        } catch {
            pending = false;
            if (!destroy.destroyed) {
                toast.error(translate.instant('RECIPE_DETAIL.EDIT_LOAD_ERROR'));
            }
        }
    };
}
