import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { catchError, map, type Observable, of } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { favoriteRecipeFromSdk } from '../../../shared/api/sdk/favorite-sdk.mapper';
import { FavoriteRecipesSdk } from '../../../shared/api/sdk/generated/api/favorite-recipes.service';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { requireSdkFields, sdkPage } from '../../../shared/api/sdk/sdk-response';
import { rethrowApiError } from '../../../shared/lib/api-error.utils';
import type { PageOf } from '../../../shared/models/page-of.data';
import type { FavoriteRecipe } from '../../../shared/models/recipe.data';
import { entityId, type FavoriteRecipeId, type RecipeId } from '../../../shared/models/semantics/entity-id';

const FAVORITE_PAGE_SIZE = 10;

export type RecipeFavoriteLookup = Pick<FavoriteRecipe, 'id' | 'recipeId'>;

@Service()
export class FavoriteRecipeService {
    private readonly http = inject(HttpClient);

    protected readonly baseUrl = environment.apiUrls.favoriteRecipes;
    private readonly sdk = createSdkConnection(FavoriteRecipesSdk, this.baseUrl, this.http);

    public getPage(page: number, limit = FAVORITE_PAGE_SIZE, search = ''): Observable<PageOf<FavoriteRecipe>> {
        return this.sdk.client.getFavoriteRecipesPage({ version: this.sdk.version, page, limit, search: search.trim() }).pipe(
            map(value => sdkPage(value, favoriteRecipeFromSdk)),
            catchError((error: unknown) => rethrowApiError('Get favorite recipe page error', error)),
        );
    }

    public getLookupPage(recipeIds: readonly RecipeId[]): Observable<RecipeFavoriteLookup[]> {
        if (recipeIds.length === 0) {
            return of([]);
        }
        return this.sdk.client.getFavoriteRecipesLookup({ version: this.sdk.version, recipeIds: [...new Set(recipeIds)] }).pipe(
            map(rows =>
                rows.map(row => {
                    const value = requireSdkFields(row, ['id', 'recipeId']);
                    return { id: entityId<'favorite-recipe'>(value.id), recipeId: entityId<'recipe'>(value.recipeId) };
                }),
            ),
            catchError((error: unknown) => rethrowApiError('Get favorite recipes error', error)),
        );
    }

    public isFavorite(recipeId: RecipeId): Observable<boolean> {
        return this.sdk.client
            .getFavoriteRecipesCheckByRecipeId({ version: this.sdk.version, recipeId })
            .pipe(catchError((error: unknown) => rethrowApiError('Check favorite recipe error', error)));
    }

    public add(
        recipeId: RecipeId,
        name?: string,
        preferredServings?: number,
        expectedServingRevision?: string,
    ): Observable<FavoriteRecipe> {
        const addFavoriteRecipeHttpRequest = { recipeId, name, preferredServings, expectedServingRevision };
        return this.sdk.client.postFavoriteRecipes({ version: this.sdk.version, addFavoriteRecipeHttpRequest }).pipe(
            map(favoriteRecipeFromSdk),
            catchError((error: unknown) => rethrowApiError('Add favorite recipe error', error)),
        );
    }

    public update(id: FavoriteRecipeId, preferredServings: number | null, expectedServingRevision: string): Observable<FavoriteRecipe> {
        const updateFavoriteRecipeHttpRequest = { preferredServings, expectedServingRevision };
        return this.sdk.client.putFavoriteRecipesById({ version: this.sdk.version, id, updateFavoriteRecipeHttpRequest }).pipe(
            map(favoriteRecipeFromSdk),
            catchError((error: unknown) => rethrowApiError('Update favorite recipe error', error)),
        );
    }

    public remove(id: FavoriteRecipeId): Observable<void> {
        return this.sdk.client.deleteFavoriteRecipesById({ version: this.sdk.version, id }).pipe(
            map(() => {}),
            catchError((error: unknown) => rethrowApiError('Remove favorite recipe error', error)),
        );
    }
}
