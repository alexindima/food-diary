import { inject } from '@angular/core';
import type { ResolveFn } from '@angular/router';
import { catchError, map, of } from 'rxjs';

import type { Recipe } from '../../../shared/models/recipe.data';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { RecipeService } from '../api/recipe.service';
import { RecipeNavigationService } from '../lib/recipe-navigation.service';

export const recipeResolver: ResolveFn<Recipe | null> = route => {
    const recipeService = inject(RecipeService);
    const navigationService = inject(RecipeNavigationService);

    const recipeId = route.paramMap.get('id');
    if (recipeId === null || recipeId.trim().length === 0) {
        void navigationService.navigateToRecipeListAsync();
        return of(null);
    }

    return recipeService.getById(entityId<'recipe'>(recipeId), false).pipe(
        map(recipe => {
            if (recipe === null || !recipe.isOwnedByCurrentUser || recipe.usageCount > 0) {
                void navigationService.navigateToRecipeListAsync();
                return null;
            }

            return recipe;
        }),
        catchError(() => {
            void navigationService.navigateToRecipeListAsync();
            return of(null);
        }),
    );
};
