import { DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize } from 'rxjs';

import type { RecipeId } from '../../../shared/models/semantics/entity-id';
import type { RecipePlanData, RecipePlanDialogComponent, RecipePlanResult } from '../../meal-plans/contracts/recipe-plan-dialog';

export function injectRecipePlan(onSaved?: () => void): (id: RecipeId) => Promise<void> {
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
            const { RecipePlanDialogComponent: component } = await import('../../meal-plans/contracts/recipe-plan-dialog');
            if (destroy.destroyed) {
                return;
            }
            const ref = dialogs.open<RecipePlanDialogComponent, RecipePlanData, RecipePlanResult>(component, {
                size: 'md',
                data: { recipeId },
            });
            ref.afterClosed()
                .pipe(
                    takeUntilDestroyed(destroy),
                    finalize(() => {
                        pending = false;
                    }),
                )
                .subscribe(result => {
                    if (result !== undefined) {
                        onSaved?.();
                    }
                });
        } catch {
            pending = false;
            if (!destroy.destroyed) {
                toast.error(translate.instant('MEAL_PLANS.RECIPE_STATUS.LOAD_FAILED'));
            }
        }
    };
}
