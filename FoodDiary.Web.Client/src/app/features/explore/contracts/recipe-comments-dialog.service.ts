import { type DestroyRef, inject, Service } from '@angular/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { firstValueFrom } from 'rxjs';

import type { RecipeCommentId, RecipeId } from '../../../shared/models/semantics/entity-id';

@Service()
export class RecipeCommentsDialogService {
    private readonly dialogs = inject(FdUiDialogService);

    public async openAsync(
        recipeId: RecipeId,
        owner: DestroyRef,
        isCurrent: () => boolean,
        pinnedCommentId?: RecipeCommentId,
    ): Promise<void> {
        const { RecipeCommentsDialogComponent } = await import('../dialogs/recipe-comments-dialog/recipe-comments-dialog');
        if (owner.destroyed || !isCurrent()) {
            return;
        }
        const dialog = this.dialogs.open(RecipeCommentsDialogComponent, { preset: 'form', data: { recipeId, pinnedCommentId } });
        const unregister = owner.onDestroy(() => {
            dialog.close();
        });
        await firstValueFrom(dialog.afterClosed(), { defaultValue: undefined }).finally(unregister);
    }
}
