import { inject } from '@angular/core';
import type { RedirectCommand, ResolveFn } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { catchError, map, of } from 'rxjs';

import { type Recipe, RecipeVisibility } from '../../../shared/models/recipe.data';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { RecipeService } from '../api/recipe.service';
import { privateRecipeDraft } from '../lib/recipe-copy-draft';
import { RecipeNavigationService } from '../lib/recipe-navigation.service';

export const recipeCopyResolver: ResolveFn<Recipe> = route => {
    const recipes = inject(RecipeService);
    const navigation = inject(RecipeNavigationService);
    const toast = inject(FdUiToastService);
    const translate = inject(TranslateService);
    const fail = (key = 'RECIPE_DETAIL.DUPLICATE_ERROR'): RedirectCommand => {
        toast.error(translate.instant(key));
        return navigation.rejectEditor(route.queryParams);
    };
    const id = route.paramMap.get('id')?.trim();
    if (id === undefined || id.length === 0) {
        return fail();
    }
    return recipes.getById(entityId<'recipe'>(id), true).pipe(
        catchError(() => of(null)),
        map(source => {
            if (source === null || (!source.isOwnedByCurrentUser && source.visibility !== RecipeVisibility.Public)) {
                return fail();
            }
            return privateRecipeDraft(source) ?? fail('RECIPE_DETAIL.COPY_INCOMPLETE');
        }),
    );
};
