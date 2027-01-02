import { inject, Service } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, merge, takeUntil } from 'rxjs';

import { AuthService } from '../../../services/auth.service';
import { SessionEventsService } from '../../../shared/auth/session-events.service';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { RecipeService } from '../api/recipe.service';
import { RecipeDetailActionResult } from '../components/detail/recipe-detail-lib/recipe-detail.types';

type Options = {
    recommendedServings?: number | null;
    expectedRevision?: string | null;
    editDraft?: boolean;
    rowKey?: string;
    isCurrent?: () => boolean;
};

@Service()
export class RecipePortionDialogService {
    private readonly recipes = inject(RecipeService);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly auth = inject(AuthService);
    private readonly session = inject(SessionEventsService);

    public async openAsync(recipeId: string, options: Options = {}): Promise<boolean> {
        const owner = this.auth.getUserId();
        if (owner === null || options.isCurrent?.() === false) {
            return false;
        }
        let ended = false;
        const end = merge(this.session.authenticated$, this.session.sessionEnded$, this.session.localSessionInvalidating$);
        const current = (): boolean => !ended && this.auth.getUserId() === owner && options.isCurrent?.() !== false;
        const subscription = end.subscribe(() => {
            ended = true;
        });
        try {
            const [recipe, { RecipeDetailComponent }] = await Promise.all([
                firstValueFrom(this.recipes.getById(entityId<'recipe'>(recipeId)).pipe(takeUntil(end)), { defaultValue: null }),
                import('../components/detail/recipe-detail/recipe-detail'),
            ]);
            if (!current()) {
                return false;
            }
            if (recipe?.id !== recipeId) {
                this.toast.error(this.translate.instant('ERRORS.LOAD_FAILED_MESSAGE'));
                return false;
            }
            const ref = this.dialogs.open(RecipeDetailComponent, {
                preset: 'detail',
                size: 'md',
                data: { ...recipe, ...options, portionOnly: true, isCurrent: current },
            });
            subscription.add(
                end.subscribe(() => {
                    ref.close();
                }),
            );
            const result = await firstValueFrom(ref.afterClosed(), { defaultValue: null });
            return result instanceof RecipeDetailActionResult && result.action === 'AddToMeal';
        } finally {
            subscription.unsubscribe();
        }
    }
}
