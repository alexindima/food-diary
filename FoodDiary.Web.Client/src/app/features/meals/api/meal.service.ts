import { HttpClient, HttpErrorResponse, type HttpResponse, HttpStatusCode } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { replayableCreate } from 'fd-api/replayable-create';
import { catchError, defer, map, type Observable, of, throwError } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { favoriteMealFromSdk } from '../../../shared/api/sdk/favorite-sdk.mapper';
import { type GetMealsRequestParams, MealsSdk } from '../../../shared/api/sdk/generated/api/meals.service';
import type { RepeatedMealDayHttpResponse } from '../../../shared/api/sdk/generated/model/repeated-meal-day-http-response';
import { mealFromSdk, mealRequestToSdk } from '../../../shared/api/sdk/meal-sdk.mapper';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { sdkQueryString } from '../../../shared/api/sdk/sdk-query';
import { requireSdkFields, sdkPage } from '../../../shared/api/sdk/sdk-response';
import { rethrowApiError } from '../../../shared/lib/api-error.utils';
import type { Meal, MealFilters, MealManageDto, MealOverview, MealOverviewFilters } from '../../../shared/models/meal.data';
import type { PageOf } from '../../../shared/models/page-of.data';
import type { UtcInstant } from '../../../shared/models/semantics/date-value';
import type { MealId } from '../../../shared/models/semantics/entity-id';
import { BrowserPerformanceService } from '../../../shared/platform/browser-performance.service';
import type { MealRepeatSelectionRequest } from '../lib/detail/meal-repeat-selection.types';
import type { MealRepeatDayReceipt, MealRepeatDayRequest } from '../lib/repeat-day/meal-repeat-day.types';
import { MEAL_API_DEFAULT_FAVORITE_LIMIT } from './meal-api.config';

const HTTP_DATE_PRECISION_MS = 1_000;

function repeatReceipt(response: HttpResponse<RepeatedMealDayHttpResponse>, start: number): MealRepeatDayReceipt {
    if (response.body === null) {
        throw new Error('Missing day repeat receipt');
    }
    const { count, undoToken, undoUntilUtc } = requireSdkFields(response.body, ['count', 'undoToken', 'undoUntilUtc']);
    // Replays return the original expiry but a fresh HTTP Date. Using the start of this attempt
    // accounts for time in transit. Without a server clock a replay cannot safely offer undo.
    const server = Date.parse(response.headers.get('Date') ?? '');
    const left = Date.parse(undoUntilUtc) - server - HTTP_DATE_PRECISION_MS;
    return { count, undoToken, undoDeadlineMs: Number.isFinite(left) && left > 0 ? start + left : 0 };
}

@Service()
export class MealService {
    private readonly http = inject(HttpClient);
    private readonly clock = inject(BrowserPerformanceService);

    protected readonly baseUrl = environment.apiUrls.meals;
    private readonly sdk = createSdkConnection(MealsSdk, this.baseUrl, this.http);

    public query(page: number, limit: number, filters: MealFilters): Observable<PageOf<Meal>> {
        return this.sdk.client.getMeals({ ...this.mealFiltersToSdk(filters), page, limit }).pipe(
            map(pageData => sdkPage(pageData, response => mealFromSdk(response))),
            catchError((error: unknown) => rethrowApiError('Query meals error', error)),
        );
    }

    public queryOverview(
        page: number,
        limit: number,
        filters: MealOverviewFilters,
        favorites: { limit?: number; include?: boolean } = {},
    ): Observable<MealOverview> {
        return this.sdk.client
            .getMealsOverview({
                ...this.mealFiltersToSdk(filters),
                dateToExclusive: filters.dateToExclusive,
                page,
                limit,
                favoriteLimit: favorites.limit ?? MEAL_API_DEFAULT_FAVORITE_LIMIT,
                includeFavorites: favorites.include ?? true,
                groupByDay: filters.groupByDay,
                diaryDate: filters.diaryDate,
                stripStart: filters.stripStart,
                search: filters.search,
                timeZoneId: filters.timeZoneId ?? new Intl.DateTimeFormat().resolvedOptions().timeZone,
                timeZoneOffsetMinutes: filters.timeZoneOffsetMinutes ?? -new Date().getTimezoneOffset(),
            })
            .pipe(
                map(response => {
                    const value = requireSdkFields(response, ['allMeals', 'favoriteItems', 'favoriteTotalCount']);
                    return {
                        allMeals: sdkPage(value.allMeals, item => mealFromSdk(item)),
                        datesWithMeals: value.datesWithMeals ?? [],
                        daySummaries: value.daySummaries?.map(day => requireSdkFields(day, ['date', 'totalCalories', 'mealCount'])) ?? [],
                        favoriteItems: value.favoriteItems.map(favoriteMealFromSdk),
                        favoriteTotalCount: value.favoriteTotalCount,
                    };
                }),
                catchError((error: unknown) => rethrowApiError('Query meal overview error', error)),
            );
    }

    public getById(id: MealId): Observable<Meal | null> {
        return this.sdk.client.getMealsById({ version: this.sdk.version, id }).pipe(
            map(response => mealFromSdk(response)),
            catchError(() => of(null)),
        );
    }

    public create(data: MealManageDto, idempotencyKey?: string): Observable<Meal> {
        return replayableCreate(
            key =>
                this.sdk.client.postMeals({
                    version: this.sdk.version,
                    idempotencyKey: key,
                    createMealHttpRequest: mealRequestToSdk(data),
                }),
            idempotencyKey,
        ).pipe(
            map(response => mealFromSdk(response)),
            catchError((error: unknown) => rethrowApiError('Create meal error', error)),
        );
    }

    public confirmRecognition(data: MealManageDto, operationId: string): Observable<Meal> {
        return this.sdk.client
            .postMealsRecognitionsByOperationIdConfirm({
                version: this.sdk.version,
                operationId,
                createMealHttpRequest: mealRequestToSdk(data),
            })
            .pipe(map(response => mealFromSdk(response)));
    }

    public undoRecognition(operationId: string): Observable<void> {
        return this.sdk.client.postMealsRecognitionsByOperationIdUndo({ version: this.sdk.version, operationId }).pipe(
            map(response => {
                requireSdkFields(response, ['status']);
            }),
        );
    }

    public update(id: MealId, data: MealManageDto, expectedRevision: string | null | undefined): Observable<Meal> {
        if (expectedRevision === undefined || expectedRevision === null || expectedRevision.length === 0) {
            return throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict, error: { error: 'Meal.Changed' } }));
        }
        return this.sdk.client
            .patchMealsById({ version: this.sdk.version, id, expectedRevision, updateMealHttpRequest: mealRequestToSdk(data) })
            .pipe(
                map(response => mealFromSdk(response)),
                catchError((error: unknown) => rethrowApiError('Update meal error', error)),
            );
    }

    public deleteById(id: MealId, expectedRevision: string | null | undefined): Observable<void> {
        if (expectedRevision === undefined || expectedRevision === null || expectedRevision.trim().length === 0) {
            return throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict, error: { error: 'Meal.Changed' } }));
        }
        return this.sdk.client
            .deleteMealsById({ version: this.sdk.version, id, expectedRevision })
            .pipe(catchError((error: unknown) => rethrowApiError('Delete meal error', error)));
    }

    public repeat(
        id: MealId,
        targetDate: UtcInstant,
        mealType?: string,
        options?: { servings: number; expectedRevision?: string | null },
    ): Observable<Meal> {
        return replayableCreate(idempotencyKey =>
            this.sdk.client.postMealsByIdRepeat({
                version: this.sdk.version,
                id,
                idempotencyKey,
                repeatMealHttpRequest: {
                    targetDate,
                    mealType,
                    servings: options?.servings ?? 1,
                    expectedRevision: options?.expectedRevision,
                },
            }),
        ).pipe(
            map(response => mealFromSdk(response)),
            catchError((error: unknown) => rethrowApiError('Repeat meal error', error)),
        );
    }

    public repeatSelection(id: MealId, request: MealRepeatSelectionRequest, key: string): Observable<MealRepeatDayReceipt> {
        return replayableCreate(
            idempotencyKey =>
                defer(() => {
                    const start = this.clock.now();
                    return this.sdk.client
                        .postMealsByIdRepeatSelection(
                            { version: this.sdk.version, id, idempotencyKey, repeatMealSelectionHttpRequest: request },
                            'response',
                        )
                        .pipe(map(response => repeatReceipt(response, start)));
                }),
            key,
        );
    }

    public repeatDay(request: MealRepeatDayRequest, key: string): Observable<MealRepeatDayReceipt> {
        return replayableCreate(
            idempotencyKey =>
                defer(() => {
                    const start = this.clock.now();
                    return this.sdk.client
                        .postMealsRepeatDay({ version: this.sdk.version, idempotencyKey, repeatMealDayHttpRequest: request }, 'response')
                        .pipe(map(response => repeatReceipt(response, start)));
                }),
            key,
        );
    }

    public undoRepeatedDay(undoToken: string): Observable<number> {
        return this.sdk.client
            .postMealsRepeatDayUndo({
                version: this.sdk.version,
                undoRepeatedMealDayHttpRequest: { undoToken },
            })
            .pipe(map(response => requireSdkFields(response, ['count']).count));
    }

    private mealFiltersToSdk(filters: MealFilters): GetMealsRequestParams {
        return { version: this.sdk.version, ...filters, mealTypes: sdkQueryString(filters.mealTypes) };
    }
}
