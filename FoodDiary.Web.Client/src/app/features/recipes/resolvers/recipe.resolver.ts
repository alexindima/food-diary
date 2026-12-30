import { HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { NavigationStart, type RedirectCommand, type ResolveFn, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { catchError, filter, map, of, takeUntil } from 'rxjs';

import type { Recipe } from '../../../shared/models/recipe.data';
import { ingredientEditorSource } from '../../../shared/models/recipe-ingredient';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { RecipeService } from '../api/recipe.service';
import { privateRecipeDraft } from '../lib/recipe-copy-draft';
import { RecipeNavigationService } from '../lib/recipe-navigation.service';

export const recipeResolver: ResolveFn<Recipe> = route => {
    const recipeService = inject(RecipeService);
    const navigation = inject(RecipeNavigationService);
    const router = inject(Router);
    const toast = inject(FdUiToastService);
    const translate = inject(TranslateService);

    const fail = (key = 'RECIPE_DETAIL.EDIT_UNAVAILABLE'): RedirectCommand => {
        toast.error(translate.instant(key));
        return navigation.rejectEditor(route.queryParams);
    };
    const offerCopy = (recipe: Recipe): RedirectCommand => {
        if (privateRecipeDraft(recipe) === null) {
            return fail('RECIPE_DETAIL.EDIT_IN_USE');
        }
        const redirect = navigation.rejectEditor(route.queryParams);
        const listUrl = router.serializeUrl(redirect.redirectTo);
        const leaveList = router.events.pipe(filter(event => event instanceof NavigationStart && event.url !== listUrl));
        toast
            .info(translate.instant('RECIPE_DETAIL.EDIT_IN_USE'), {
                key: `recipe-in-use-${recipe.id}`,
                action: translate.instant('RECIPE_DETAIL.COPY_ACTION'),
            })
            .onAction()
            .pipe(takeUntil(leaveList))
            .subscribe(() => {
                if (router.url === listUrl) {
                    void navigation.navigateToRecipeCopyAsync(recipe.id);
                }
            });
        return redirect;
    };
    const recipeId = route.paramMap.get('id')?.trim();
    if (recipeId === undefined || recipeId.length === 0) {
        return fail();
    }

    return recipeService.getForEdit(entityId<'recipe'>(recipeId)).pipe(
        map(recipe => {
            if (recipe?.isOwnedByCurrentUser !== true) {
                return fail();
            }
            // A full edit would replace the entire composition, including rows hidden by the server.
            if (
                recipe.steps.some(step => step.ingredients.some(item => ingredientEditorSource(item).kind === 'missing')) ||
                (recipe.publicationStatus !== null && recipe.publicationStatus !== undefined && (recipe.revision?.trim() ?? '') === '')
            ) {
                return fail('RECIPE_DETAIL.EDIT_INCOMPLETE');
            }
            return recipe.usageCount === 0 ? recipe : offerCopy(recipe);
        }),
        catchError((error: unknown) => {
            const unavailable =
                error instanceof HttpErrorResponse &&
                [HTTP_STATUS.NotFound, HTTP_STATUS.Forbidden, HTTP_STATUS.BadRequest].includes(error.status);
            return of(unavailable ? fail() : fail('RECIPE_DETAIL.EDIT_LOAD_ERROR'));
        }),
    );
};
