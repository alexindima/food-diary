import { HttpClient, type HttpContext } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { replayableCreate } from 'fd-api/replayable-create';
import { catchError, map, type Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { favoriteRecipeFromSdk } from '../../../shared/api/sdk/favorite-sdk.mapper';
import { type GetRecipesRequestParams, RecipesSdk } from '../../../shared/api/sdk/generated/api/recipes.service';
import type { UpdateRecipeHttpRequest } from '../../../shared/api/sdk/generated/model/update-recipe-http-request';
import { recipeFromSdk } from '../../../shared/api/sdk/recipe-sdk.mapper';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { sdkQueryString, sdkQueryValue } from '../../../shared/api/sdk/sdk-query';
import { requireSdkFields, sdkOptional, sdkPage } from '../../../shared/api/sdk/sdk-response';
import { fallbackApiError, rethrowApiError } from '../../../shared/lib/api-error.utils';
import type { PageOf } from '../../../shared/models/page-of.data';
import type { Recipe, RecipeDto, RecipeFilters, RecipeOverview } from '../../../shared/models/recipe.data';
import type { RecipeId } from '../../../shared/models/semantics/entity-id';
import type { RecipeScope, RecipeSort } from '../lib/list/recipe-list-query';
import { RECIPE_API_LIMITS } from './recipe-api.tokens';

export type RecipeOverviewQuery = {
    page: number;
    limit: number;
    filters?: RecipeFilters;
    scope?: RecipeScope;
    sortBy?: RecipeSort;
    includePublic?: boolean;
    recentLimit?: number;
    favoriteLimit?: number;
    picker?: boolean;
    excludedRecipeId?: string;
};

@Service()
export class RecipeService {
    private readonly defaultLimits = inject(RECIPE_API_LIMITS);
    private readonly http = inject(HttpClient);

    protected readonly baseUrl = environment.apiUrls.recipes;
    private readonly sdk = createSdkConnection(RecipesSdk, this.baseUrl, this.http);

    public query(page: number, limit: number, filters?: RecipeFilters, includePublic = true): Observable<PageOf<Recipe>> {
        return this.fetchPage(page, limit, filters, includePublic).pipe(
            catchError((error: unknown) =>
                fallbackApiError('Query recipes error', error, { data: [], page, limit, totalPages: 0, totalItems: 0 }),
            ),
        );
    }

    public queryForPicker(page: number, limit: number, filters?: RecipeFilters, includePublic = true): Observable<PageOf<Recipe>> {
        return this.fetchPage(page, limit, filters, includePublic).pipe(
            catchError((error: unknown) => rethrowApiError('Query recipes error', error)),
        );
    }

    public getById(id: RecipeId, includePublic = true): Observable<Recipe | null> {
        // Meal, plan and cooking flows use the active serving revision even for the owner.
        return this.fetchRecipe(id, includePublic, false).pipe(
            catchError((error: unknown) => fallbackApiError('Get recipe error', error, null)),
        );
    }

    public getForEdit(id: RecipeId): Observable<Recipe | null> {
        return this.fetchRecipe(id, false, true);
    }

    private fetchRecipe(id: RecipeId, includePublic: boolean, includeDraft: boolean): Observable<Recipe | null> {
        return this.sdk.client
            .getRecipesById({ version: this.sdk.version, id, includePublic, includeDraft })
            .pipe(map(value => sdkOptional(value, recipeFromSdk)));
    }

    public getRecent(limit?: number, includePublic = true): Observable<Recipe[]> {
        return this.sdk.client
            .getRecipesRecent({ version: this.sdk.version, limit: limit ?? this.defaultLimits.recent, includePublic })
            .pipe(
                map(values => values.map(recipeFromSdk)),
                catchError((error: unknown) => fallbackApiError('Get recent recipes error', error, [])),
            );
    }

    public queryOverview(query: RecipeOverviewQuery, context?: HttpContext): Observable<RecipeOverview> {
        const {
            page,
            limit,
            filters,
            includePublic = true,
            recentLimit = this.defaultLimits.overviewRecent,
            favoriteLimit = this.defaultLimits.overviewFavorite,
        } = query;
        return this.sdk.client
            .getRecipesOverview(
                {
                    ...this.recipeFiltersToSdk(filters),
                    page,
                    limit,
                    includePublic,
                    recentLimit,
                    favoriteLimit,
                    scope: query.scope,
                    sortBy: query.sortBy,
                    ...(query.picker === true ? { picker: true, excludedRecipeId: query.excludedRecipeId } : {}),
                },
                'body',
                false,
                { context },
            )
            .pipe(
                map(response => {
                    const value = requireSdkFields(response, ['recentItems', 'allRecipes', 'favoriteItems', 'favoriteTotalCount']);
                    return {
                        ...value,
                        mineTotalCount: value.mineTotalCount ?? undefined,
                        recentItems: value.recentItems.map(recipeFromSdk),
                        allRecipes: sdkPage(value.allRecipes, recipeFromSdk),
                        favoriteItems: value.favoriteItems.map(favoriteRecipeFromSdk),
                    };
                }),
                catchError((error: unknown) => rethrowApiError('Query recipe overview error', error)),
            );
    }

    public create(data: RecipeDto, key?: string): Observable<Recipe> {
        return replayableCreate(
            idempotencyKey => this.sdk.client.postRecipes({ version: this.sdk.version, idempotencyKey, createRecipeHttpRequest: data }),
            key,
        ).pipe(
            map(recipeFromSdk),
            catchError((error: unknown) => rethrowApiError('Create recipe error', error)),
        );
    }

    private fetchPage(page: number, limit: number, filters: RecipeFilters | undefined, includePublic: boolean): Observable<PageOf<Recipe>> {
        return this.sdk.client
            .getRecipes({ ...this.recipeFiltersToSdk(filters), page, limit, includePublic })
            .pipe(map(value => sdkPage(value, recipeFromSdk)));
    }

    private recipeFiltersToSdk(filters?: RecipeFilters): GetRecipesRequestParams {
        return {
            version: this.sdk.version,
            search: sdkQueryString(filters?.search?.trim()),
            category: sdkQueryString(filters?.category?.trim()),
            maxTotalTime: sdkQueryValue(filters?.maxTotalTime),
            caloriesFrom: sdkQueryValue(filters?.caloriesFrom),
            caloriesTo: sdkQueryValue(filters?.caloriesTo),
            hasImage: sdkQueryValue(filters?.hasImage),
        };
    }

    public update(id: RecipeId, data: RecipeDto, expectedRevision: string): Observable<Recipe> {
        const request = {
            ...data,
            clearPrepTime: data.prepTime === null,
            clearCookTime: data.cookTime === null,
            clearCookedWeightGrams: data.cookedWeightGrams === null,
        };
        return this.patch(id, request, expectedRevision);
    }

    public updateCookedWeight(recipe: Recipe, grams: number, expectedRevision: string): Observable<Recipe> {
        // PATCH requires the original nutrition mode and totals. Omit the steps and media entirely.
        const manual = recipe.isNutritionAutoCalculated
            ? {}
            : {
                  manualCalories: recipe.manualCalories ?? recipe.totalCalories,
                  manualProteins: recipe.manualProteins ?? recipe.totalProteins,
                  manualFats: recipe.manualFats ?? recipe.totalFats,
                  manualCarbs: recipe.manualCarbs ?? recipe.totalCarbs,
                  manualFiber: recipe.manualFiber ?? recipe.totalFiber,
                  manualAlcohol: recipe.manualAlcohol ?? recipe.totalAlcohol,
              };
        return this.patch(
            recipe.id,
            {
                cookedWeightGrams: grams,
                calculateNutritionAutomatically: recipe.isNutritionAutoCalculated,
                ...manual,
            },
            expectedRevision,
        );
    }

    private patch(id: RecipeId, request: UpdateRecipeHttpRequest, expectedRevision: string): Observable<Recipe> {
        return this.sdk.client.patchRecipesById({ version: this.sdk.version, id, expectedRevision, updateRecipeHttpRequest: request }).pipe(
            map(recipeFromSdk),
            catchError((error: unknown) => rethrowApiError('Update recipe error', error)),
        );
    }

    public deleteById(id: RecipeId): Observable<void> {
        return this.sdk.client
            .deleteRecipesById({ version: this.sdk.version, id })
            .pipe(catchError((error: unknown) => rethrowApiError('Delete recipe error', error)));
    }

    public duplicate(id: RecipeId): Observable<Recipe> {
        return replayableCreate(idempotencyKey =>
            this.sdk.client.postRecipesByIdDuplicate({ version: this.sdk.version, id, idempotencyKey }),
        ).pipe(
            map(recipeFromSdk),
            catchError((error: unknown) => rethrowApiError('Duplicate recipe error', error)),
        );
    }
}
