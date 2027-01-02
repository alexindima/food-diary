import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { catchError, map, type Observable, of } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { favoriteMealFromSdk } from '../../../shared/api/sdk/favorite-sdk.mapper';
import { FavoriteMealsSdk } from '../../../shared/api/sdk/generated/api/favorite-meals.service';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { requireSdkFields, sdkPage } from '../../../shared/api/sdk/sdk-response';
import { rethrowApiError } from '../../../shared/lib/api-error.utils';
import type { FavoriteMeal } from '../../../shared/models/meal.data';
import type { PageOf } from '../../../shared/models/page-of.data';
import { entityId, type FavoriteMealId, type MealId } from '../../../shared/models/semantics/entity-id';

const FAVORITE_PAGE_SIZE = 10;

@Service()
export class FavoriteMealService {
    private readonly http = inject(HttpClient);

    protected readonly baseUrl = environment.apiUrls.favoriteMeals;
    private readonly sdk = createSdkConnection(FavoriteMealsSdk, this.baseUrl, this.http);

    public getPage(page: number, limit = FAVORITE_PAGE_SIZE, search = ''): Observable<PageOf<FavoriteMeal>> {
        return this.sdk.client.getFavoriteMealsPage({ version: this.sdk.version, page, limit, search: search.trim() }).pipe(
            map(value => sdkPage(value, favoriteMealFromSdk)),
            catchError((error: unknown) => rethrowApiError('Get favorite meal page error', error)),
        );
    }

    public getLookupPage(mealIds: readonly MealId[]): Observable<Array<Pick<FavoriteMeal, 'id' | 'mealId'>>> {
        if (mealIds.length === 0) {
            return of([]);
        }
        return this.sdk.client.getFavoriteMealsLookup({ version: this.sdk.version, mealIds: [...new Set(mealIds)] }).pipe(
            map(rows =>
                rows.map(row => {
                    const value = requireSdkFields(row, ['id', 'mealId']);
                    return { id: entityId<'favorite-meal'>(value.id), mealId: entityId<'meal'>(value.mealId) };
                }),
            ),
            catchError((error: unknown) => rethrowApiError('Get favorite meals error', error)),
        );
    }

    public isFavorite(mealId: MealId): Observable<boolean> {
        return this.sdk.client
            .getFavoriteMealsCheckByMealId({ version: this.sdk.version, mealId })
            .pipe(catchError((error: unknown) => rethrowApiError('Check favorite meal error', error)));
    }

    public add(mealId: MealId, name?: string): Observable<FavoriteMeal> {
        return this.sdk.client.postFavoriteMeals({ version: this.sdk.version, addFavoriteMealHttpRequest: { mealId, name } }).pipe(
            map(favoriteMealFromSdk),
            catchError((error: unknown) => rethrowApiError('Add favorite meal error', error)),
        );
    }

    public restore(id: FavoriteMealId): Observable<FavoriteMeal> {
        return this.sdk.client.postFavoriteMealsByIdRestore({ version: this.sdk.version, id }).pipe(
            map(favoriteMealFromSdk),
            catchError((error: unknown) => rethrowApiError('Restore favorite meal error', error)),
        );
    }

    public remove(id: FavoriteMealId): Observable<void> {
        return this.sdk.client.deleteFavoriteMealsById({ version: this.sdk.version, id }).pipe(
            map(() => {}),
            catchError((error: unknown) => rethrowApiError('Remove favorite meal error', error)),
        );
    }
}
